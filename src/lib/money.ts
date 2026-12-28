/** Money is an integer in the currency's smallest unit; percentages are integers in hundredths of a percent. */
export const decimals = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** Reads a typed decimal exactly. Returns undefined when it is not a plain positive number with few enough decimals. */
export function parseDecimal(text: string, places: number): number | undefined {
  const m = /^(\d{1,8})(?:\.(\d*))?$/.exec(text.trim());
  if (!m || (m[2] ?? '').replace(/0+$/, '').length > places) return undefined;
  return Number(m[1]! + (m[2] ?? '').slice(0, places).padEnd(places, '0'));
}

export const showDecimal = (value: number, places: number) => {
  const digits = String(value).padStart(places + 1, '0');
  return places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
};
export const showPercent = (hundredths: number) => String(hundredths / 100);

export const moneyFormat = (currency: string, locale: string) => {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const unit = 10 ** decimals(currency);
  return (minor: number) => format.format(minor / unit);
};
