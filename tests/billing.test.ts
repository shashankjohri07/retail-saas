import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import { parseDecimal, showDecimal } from '@/lib/money';
import * as p from '@/modules/platform';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
const none = { discountType: 'percent' as const, discountValue: 0 };
let a: p.Caller;
let b: p.Caller;
let branchId: string;
let milk: string;
let soap: string;

async function person(name: string) {
  const id = newId();
  const email = `${name}-${id}@example.test`;
  await admin`insert into auth_user (id, name, email, email_verified) values (${id}, ${name}, ${email}, true)`;
  return { id, email };
}
async function shop(name: string) {
  const u = await person('owner');
  return { userId: u.id, businessId: await p.createBusiness(u.id, { name, country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' }) };
}
async function worker(permissions: p.Permission[]) {
  const role = `R${newId()}`;
  await p.saveRole(a, { name: role, permissions });
  const u = await person('worker');
  const token = await p.invite(a, { email: u.email, roleId: (await p.listRoles(a)).find((r) => r.name === role)!.id });
  await p.acceptInvitation(u.id, token);
  return { userId: u.id, businessId: a.businessId };
}
const item = (over: Partial<stock.ItemInput> = {}) => ({ name: 'Milk 1L', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '0', ...over });
const bill = (expectedTotal: number, over: Partial<selling.InvoiceInput> = {}): selling.InvoiceInput =>
  ({ id: newId(), branchId, customerId: null, ...none, lines: [{ itemId: milk, qty: 1, ...none }], expectedTotal, ...over });

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
  [a, b] = [await shop('Bill A'), await shop('Bill B')];
  branchId = (await selling.billingBranches(a))[0]!.id;
  milk = await stock.saveItem(a, item({ sku: 'MILK', barcode: '8901234567890' }));
  soap = await stock.saveItem(a, item({ name: 'Soap 100%', sku: 'SOAP', price: '33.33', taxRate: '18' }));
  await stock.postOpeningStock(a, { branchId, lines: [{ itemId: milk, qty: 1000 }, { itemId: soap, qty: 1000 }] });
});

describe('numbers', () => {
  it('reads and shows decimals exactly', () => {
    expect([parseDecimal('19.99', 2), parseDecimal('5', 2), parseDecimal('5.', 2), parseDecimal('1.500', 2)]).toEqual([1999, 500, 500, 150]);
    for (const bad of ['', '-1', '1,000', '1.005', 'abc', '1e3']) expect(parseDecimal(bad, 2)).toBeUndefined();
    expect([showDecimal(5, 2), showDecimal(1999, 2), showDecimal(7, 0)]).toEqual(['0.05', '19.99', '7']);
  });
  it('takes the item discount, then the bill discount, then tax', () => {
    const t = selling.billTotals([
      { price: 10000, qty: 2, taxRate: 1800, discountType: 'percent', discountValue: 1000 },
      { price: 5000, qty: 1, taxRate: 500, discountType: 'amount', discountValue: 1000 },
    ], { discountType: 'amount', discountValue: 2200 });
    expect(t).toMatchObject({ subtotal: 25000, lineDiscount: 3000, billDiscount: 2200, tax: 2916 + 180, total: 25000 - 3000 - 2200 + 3096 });
  });
  it('spreads an uneven bill discount without losing a paisa', () => {
    const line = { price: 100, qty: 1, taxRate: 0, ...none };
    const t = selling.billTotals([line, line, line], { discountType: 'amount', discountValue: 100 });
    expect(t.lines.map((l) => l.billDiscount)).toEqual([34, 33, 33]);
    expect(t.lines.reduce((s, l) => s + l.total, 0)).toBe(t.total);
  });
  it('flags a discount above the price', () => {
    const line = { price: 100, qty: 1, taxRate: 0, ...none };
    expect(selling.billTotals([{ ...line, discountType: 'amount', discountValue: 101 }], none).tooMuch).toBe(true);
    expect(selling.billTotals([line], { discountType: 'percent', discountValue: 10001 }).tooMuch).toBe(true);
  });
});

describe('item search', () => {
  it('finds a scanned barcode exactly, and suggests by name', async () => {
    expect(await stock.searchItems(a, '8901234567890')).toMatchObject({ exact: milk });
    expect(await stock.searchItems(a, 'milk')).toMatchObject({ exact: milk });
    const typed = await stock.searchItems(a, 'oap');
    expect([typed.exact, typed.items.map((i) => i.id)]).toEqual([undefined, [soap]]);
    expect((await stock.searchItems(a, '890123')).items).toEqual([]);
    expect((await stock.searchItems(a, '%')).items.map((i) => i.id)).toEqual([soap]);
    expect((await stock.searchItems(b, 'milk')).items).toEqual([]);
  });
  it('refuses a repeated SKU or barcode', async () => {
    await expect(stock.saveItem(a, item({ sku: 'MILK' }))).rejects.toThrow('itemDuplicate');
    await expect(stock.saveItem(a, item({ barcode: '8901234567890' }))).rejects.toThrow('itemDuplicate');
  });
  it('locks the currency once prices exist', async () => {
    const now = await p.getBusiness(a);
    await expect(p.updateBusiness(a, { ...now, address: '', currency: 'USD' })).rejects.toThrow('currencyLocked');
  });
});

describe('bills', () => {
  it('saves a draft, issues it once with a number, and then freezes it', async () => {
    const input = bill(10000);
    await selling.saveInvoice(a, input, false);
    await selling.saveInvoice(a, input, true);
    const saved = (await selling.getInvoice(a, input.id))!.invoice;
    expect(saved).toMatchObject({ status: 'submitted', total: 10000 });
    expect(saved.number).toMatch(/^INV-\d{5}$/);
    await expect(selling.saveInvoice(a, input, true)).rejects.toThrow('notDraft');
    await expect(selling.deleteDraft(a, input.id)).rejects.toThrow('notDraft');
    await expect(admin`update invoices set total = 1 where id = ${input.id}`).rejects.toThrow('issued');
    await expect(admin`delete from invoice_lines where invoice_id = ${input.id}`).rejects.toThrow('issued');
    await expect(stock.deleteItem(a, milk)).rejects.toThrow('inUse');
    await selling.cancelInvoice(a, input.id);
    expect((await selling.getInvoice(a, input.id))!.invoice.status).toBe('cancelled');
  });
  it('gives different numbers to bills issued together, and one bill to a double click', async () => {
    const [x, y] = [bill(10000), bill(10000)];
    await Promise.all([selling.saveInvoice(a, x, true), selling.saveInvoice(a, y, true)]);
    const numbers = await Promise.all([x, y].map(async (i) => (await selling.getInvoice(a, i.id))!.invoice.number));
    expect(new Set(numbers).size).toBe(2);
    const twice = bill(10000);
    const results = await Promise.allSettled([selling.saveInvoice(a, twice, true), selling.saveInvoice(a, twice, true)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  it('refuses a stale price and too much discount', async () => {
    await expect(selling.saveInvoice(a, bill(9999), true)).rejects.toThrow('priceChanged');
    await expect(selling.saveInvoice(a, bill(0, { discountType: 'amount', discountValue: 10001 }), true)).rejects.toThrow('discount');
  });
  it('keeps what was charged when the item changes later', async () => {
    const id = await stock.saveItem(a, item({ sku: 'EGG', price: '10' }));
    await stock.postOpeningStock(a, { branchId, lines: [{ itemId: id, qty: 10 }] });
    const [issued, draft] = [bill(1000, { lines: [{ itemId: id, qty: 1, ...none }] }), bill(1000, { lines: [{ itemId: id, qty: 1, ...none }] })];
    await selling.saveInvoice(a, issued, true);
    await selling.saveInvoice(a, draft, false);
    await stock.saveItem(a, item({ sku: 'EGG', price: '12' }), id);
    expect((await selling.getInvoice(a, issued.id))!.lines[0]!.item.price).toBe(1000);
    expect((await selling.getInvoice(a, draft.id))!.lines[0]!.item.price).toBe(1200);
  });
  it('stays inside its business, and a billed customer cannot be deleted', async () => {
    const customerId = await selling.saveCustomer(a, { name: 'Ravi', type: 'individual' });
    const input = bill(10000, { customerId });
    await selling.saveInvoice(a, input, true);
    await expect(selling.deleteCustomer(a, customerId)).rejects.toThrow('inUse');
    expect(await selling.getInvoice(b, input.id)).toBeNull();
    await expect(selling.cancelInvoice(b, input.id)).rejects.toThrow('notFound');
    const theirs = (await selling.billingBranches(b))[0]!.id;
    await expect(selling.saveInvoice(b, { ...bill(10000), branchId: theirs }, true)).rejects.toThrow('unavailable');
    await expect(selling.saveInvoice(b, { ...input, branchId: theirs }, false)).rejects.toThrow('notFound');
  });
  it('needs its own permission to submit and to cancel', async () => {
    const clerk = await worker(['invoice.create', 'item.read']);
    const input = bill(10000);
    await expect(selling.saveInvoice(clerk, input, true)).rejects.toThrow('forbidden');
    await selling.saveInvoice(clerk, input, false);
    await expect(selling.saveInvoice(clerk, input, false)).rejects.toThrow('forbidden');
    await selling.saveInvoice(a, input, true);
    await expect(selling.cancelInvoice(clerk, input.id)).rejects.toThrow('forbidden');
  });
});

describe('upload', () => {
  const rules = { existing: 'skip', errors: 'stop' } as const;
  const find = async (sku: string) => (await stock.listItems(a)).find((i) => i.sku === sku);
  it('reads quotes, line breaks and semicolons', () => {
    expect(p.parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n')).toEqual([['a', 'b'], ['x, "y"\nz', '2']]);
    expect(p.parseCsv('a;b\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']]);
  });
  it('checks without saving, then saves', async () => {
    const csv = 'SKU,Name,Price,Tax rate\nU1,Tea,50.5,5\nU2,Coffee,90,\n';
    expect(await p.upload(a, stock.itemUpload, csv, rules, false)).toMatchObject({ create: 2, bad: 0, written: false });
    expect(await find('U1')).toBeUndefined();
    expect(await p.upload(a, stock.itemUpload, csv, rules, true)).toMatchObject({ create: 2, written: true });
    expect(await find('U1')).toMatchObject({ price: 5050, taxRate: 500, unit: 'Nos' });
  });
  it('follows the rules for bad rows', async () => {
    const csv = 'sku,name,price,barcode\nU3,Good,1,\nU4,Bad,abc,\nU3,Again,1,\nU5,Taken,1,8901234567890\n';
    const checked = await p.upload(a, stock.itemUpload, csv, rules, true);
    expect(checked).toMatchObject({ create: 1, bad: 3, written: false });
    expect(checked.problems).toEqual([{ row: 3, reason: 'value', column: 'price' }, { row: 4, reason: 'repeated' }, { row: 5, reason: 'taken', column: 'barcode' }]);
    expect(await find('U3')).toBeUndefined();
    expect(await p.upload(a, stock.itemUpload, csv, { ...rules, errors: 'continue' }, true)).toMatchObject({ create: 1, written: true });
  });
  it('skips or updates existing records, and keeps columns that are not in the file', async () => {
    const csv = 'sku,price\nU1,60\n';
    expect(await p.upload(a, stock.itemUpload, csv, rules, true)).toMatchObject({ skip: 1, written: false });
    await p.upload(a, stock.itemUpload, csv, { ...rules, existing: 'update' }, true);
    expect(await find('U1')).toMatchObject({ price: 6000, name: 'Tea', taxRate: 500 });
  });
  it('matches customers by phone', async () => {
    await p.upload(a, selling.customerUpload, 'name,phone\nSita,98765 43210\n', rules, true);
    expect(await p.upload(a, selling.customerUpload, 'name,phone\nSita,9876543210\n', rules, true)).toMatchObject({ skip: 1 });
  });
  it('needs the upload permission as well as create', async () => {
    const csv = 'sku,name,price\nU9,X,1\n';
    await expect(p.upload(await worker(['item.create']), stock.itemUpload, csv, rules, true)).rejects.toThrow('forbidden');
    await expect(p.upload(await worker(['item.upload']), stock.itemUpload, csv, rules, true)).rejects.toThrow('forbidden');
    const both = await worker(['item.create', 'item.upload']);
    await expect(p.upload(both, stock.itemUpload, csv, { ...rules, existing: 'update' }, true)).rejects.toThrow('forbidden');
    await expect(p.upload(both, stock.itemUpload, csv, rules, true)).resolves.toMatchObject({ create: 1 });
  });
  it('refuses unknown columns', async () => {
    await expect(p.upload(a, stock.itemUpload, 'sku,colour\nx,red\n', rules, true)).rejects.toThrow('uploadColumns');
  });
});
