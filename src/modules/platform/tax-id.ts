const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GSTIN format and check character. */
export function isValidGstin(value: string) {
  if (!SHAPE.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(value[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return value[14] === CHARS[(36 - (sum % 36)) % 36];
}

export type TaxRecord = { legalName: string; tradeName: string; address: string };
export type TaxProvider = { lookup: (gstin: string) => Promise<TaxRecord | null> };

/** Stand-in until an authorised GST API provider is chosen. Its data is not real. */
const testProvider: TaxProvider = {
  // PAN ZZZZZ0000Z stands for "no such number", so that path can be tried too.
  lookup: async (gstin) => gstin.slice(2, 12) === 'ZZZZZ0000Z' ? null : ({
    legalName: `TEST DATA Legal Name (${gstin.slice(2, 12)})`,
    tradeName: 'TEST DATA Trade Name',
    address: `TEST DATA Address, state code ${gstin.slice(0, 2)}`,
  }),
};

export const taxProvider: TaxProvider = process.env.NODE_ENV === 'production'
  ? { lookup: async () => { throw new Error('No GST provider is configured.'); } }
  : testProvider;
