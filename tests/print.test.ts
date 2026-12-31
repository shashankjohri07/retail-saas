import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import { render } from '@/lib/template';
import * as buying from '@/modules/buying';
import * as p from '@/modules/platform';
import * as printing from '@/modules/print';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });

async function shop() {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const a: p.Caller = { userId, businessId: await p.createBusiness(userId, { name: 'Print', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' }) };
  return a;
}
const defaults = async (a: p.Caller) => Object.fromEntries((await printing.listPrintFormats(a)).filter((f) => f.isDefault).map((f) => [f.appliesTo, f.pageSize]));

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
});

describe('paper size and layouts', () => {
  it('has a layout for bills, receipts and credit notes', async () => {
    const a = await shop();
    expect(await defaults(a)).toEqual({ invoice: 'a4', receipt: 'a4', return: 'a4' });
    for (const [kind, title] of [['receipt', 'Purchase Receipt'], ['return', 'Credit Note']] as const) {
      const format = (await printing.activeFormat(a, kind))!;
      expect(render(format.bodyHtml, { business: {}, invoice: {}, lines: [] })).toContain(title);
    }
  });
  it('follows the paper size chosen in Settings, and back', async () => {
    const a = await shop();
    await printing.applyPaperSize(a, 'thermal_80');
    expect(await defaults(a)).toEqual({ invoice: 'thermal_80', receipt: 'thermal_80', return: 'thermal_80' });
    const a4 = (await printing.listPrintFormats(a)).find((f) => f.appliesTo === 'invoice' && f.pageSize === 'a4')!;
    await printing.savePrintFormat(a, { ...a4, appliesTo: 'invoice', pageSize: 'a4', isDefault: true }, a4.id);
    expect((await p.getBusiness(a)).printFormat).toBe('a4');
    expect((await printing.activeFormat(a, 'invoice'))!.id).toBe(a4.id);
  });
  it('gives a submitted receipt and return what their pages print', async () => {
    const a = await shop();
    const branchId = (await selling.billingBranches(a))[0]!.id;
    const item = await stock.saveItem(a, { name: 'Phone', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '0', isPurchaseItem: 'on' });
    const supplierId = await buying.saveSupplier(a, { name: 'Malwa', type: 'company' });
    const receiptId = newId();
    await buying.saveReceipt(a, { id: receiptId, branchId, supplierId, lines: [{ itemId: item, qty: 3, rate: 5000, taxRate: 0 }], expectedTotal: 15000 }, true);
    expect(await buying.getReceiptForPrint(a, receiptId)).toMatchObject({ supplier: { name: 'Malwa' }, lines: [{ line: { name: 'Phone' } }] });
    const billId = newId();
    const none = { discountType: 'percent' as const, discountValue: 0 };
    await selling.saveInvoice(a, { id: billId, branchId, customerId: null, ...none, lines: [{ itemId: item, qty: 2, ...none }], expectedTotal: 20000 }, true);
    const [line] = await admin`select id from invoice_lines where invoice_id = ${billId}`;
    const returnId = newId();
    await selling.saveReturn(a, { id: returnId, invoiceId: billId, lines: [{ invoiceLineId: line!.id as string, qty: 1 }] });
    const note = (await selling.getReturnForPrint(a, returnId))!;
    expect([note.bill, note.lines[0]!.line.name, Number(note.ret.total)]).toEqual(['INV-00001', 'Phone', 10000]);
    expect(await selling.getReturnForPrint(await shop(), returnId)).toBeNull();
  });
});
