/** Convert an integer to English words. Uses Indian numbering (lakh/crore)
 *  when `indian` is true, else Western (thousand/million/billion). Minor units
 *  (paise/cents) rendered as 'and 25/100' for invoice-style output. */

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function belowThousand(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ' ' + ONES[n % 10] : '');
  return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + belowThousand(n % 100) : '');
}

export function amountInWords(amountMinor: number, currencyCode: string, places: number, indian = true): string {
  if (!Number.isFinite(amountMinor)) return '';
  const divisor = Math.pow(10, places);
  const major = Math.floor(amountMinor / divisor);
  const minor = amountMinor % divisor;

  const parts: string[] = [];
  let n = major;
  if (n === 0) parts.push('zero');
  else if (indian) {
    const crore = Math.floor(n / 10_000_000); n %= 10_000_000;
    const lakh = Math.floor(n / 100_000); n %= 100_000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(belowThousand(crore) + ' crore');
    if (lakh) parts.push(belowThousand(lakh) + ' lakh');
    if (thousand) parts.push(belowThousand(thousand) + ' thousand');
    if (n) parts.push(belowThousand(n));
  } else {
    const billion = Math.floor(n / 1_000_000_000); n %= 1_000_000_000;
    const million = Math.floor(n / 1_000_000); n %= 1_000_000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (billion) parts.push(belowThousand(billion) + ' billion');
    if (million) parts.push(belowThousand(million) + ' million');
    if (thousand) parts.push(belowThousand(thousand) + ' thousand');
    if (n) parts.push(belowThousand(n));
  }

  const main = parts.join(' ').replace(/\s+/g, ' ').trim();
  const caps = main.charAt(0).toUpperCase() + main.slice(1);
  const tail = places > 0 && minor > 0 ? ` and ${String(minor).padStart(places, '0')}/${divisor}` : '';
  return `${currencyCode} ${caps}${tail} only`;
}
