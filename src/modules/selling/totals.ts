// Used by the billing screen for the live total and by the server for the saved one, so both always agree.
export type Discount = { discountType: 'percent' | 'amount'; /** Hundredths of a percent, or minor units. */ discountValue: number };
export type LineInput = Discount & { price: number; qty: number; taxRate: number };
export type LineTotals = { gross: number; discount: number; billDiscount: number; tax: number; total: number };

const divide = (a: bigint, b: bigint) => (a * 2n + b) / (b * 2n); // half up
const discountOn = (base: bigint, d: Discount) =>
  d.discountType === 'percent' ? divide(base * BigInt(d.discountValue), 10_000n) : BigInt(d.discountValue);
const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

/**
 * Line discount comes first. The bill discount is then spread over the lines by value, so tax is charged
 * on what is really paid. Quantities have up to 3 decimals.
 */
export function billTotals(lines: LineInput[], bill: Discount) {
  let tooMuch = false;
  const capped = (value: bigint, base: bigint) => (value > base ? ((tooMuch = true), base) : value);

  // Rounding on a small amount could hide this.
  if ([bill, ...lines].some((d) => d.discountType === 'percent' && d.discountValue > 10_000)) tooMuch = true;

  const rows = lines.map((l) => {
    const gross = divide(BigInt(l.price) * BigInt(Math.round(l.qty * 1000)), 1000n);
    const discount = capped(discountOn(gross, l), gross);
    return { gross, discount, net: gross - discount };
  });
  const net = sum(rows.map((r) => r.net));
  const billDiscount = capped(discountOn(net, bill), net);

  const shares = rows.map((r) => (net ? (billDiscount * r.net) / net : 0n));
  const left = Number(billDiscount - sum(shares));
  const remainder = (i: number) => (net ? (billDiscount * rows[i]!.net) % net : 0n);
  rows.map((_, i) => i).sort((a, b) => (remainder(b) > remainder(a) ? 1 : remainder(b) < remainder(a) ? -1 : a - b))
    .slice(0, left).forEach((i) => { shares[i]! += 1n; });

  const taxes = rows.map((r, i) => divide((r.net - shares[i]!) * BigInt(lines[i]!.taxRate), 10_000n));
  const tax = sum(taxes);
  const total = net - billDiscount + tax;
  return {
    lines: rows.map((r, i): LineTotals => ({
      gross: Number(r.gross), discount: Number(r.discount), billDiscount: Number(shares[i]!), tax: Number(taxes[i]!),
      total: Number(r.net - shares[i]! + taxes[i]!),
    })),
    subtotal: Number(sum(rows.map((r) => r.gross))), lineDiscount: Number(sum(rows.map((r) => r.discount))),
    billDiscount: Number(billDiscount), tax: Number(tax), total: Number(total),
    tooMuch, tooLarge: sum(rows.map((r) => r.gross)) + tax > BigInt(Number.MAX_SAFE_INTEGER),
  };
}
