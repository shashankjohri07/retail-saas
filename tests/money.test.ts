import { dayIn } from '@/lib/day';
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import { render } from '@/lib/template';
import * as accounts from '@/modules/accounts';
import * as buying from '@/modules/buying';
import * as p from '@/modules/platform';
import { INVOICE_A4_HTML } from '@/modules/print/defaults';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
const none = { discountType: 'percent' as const, discountValue: 0 };
const today = dayIn('Asia/Kolkata');

/** A new shop for each test, so books and stock start at zero. */
async function shop() {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const businessId = await p.createBusiness(userId, { name: 'Money', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' });
  const a: p.Caller = { userId, businessId };
  const branchId = (await selling.billingBranches(a))[0]!.id;
  const phone = await stock.saveItem(a, { name: 'Phone', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '18', isPurchaseItem: 'on' });
  const customerId = await selling.saveCustomer(a, { name: 'Rahul', type: 'individual' });
  const supplierId = await buying.saveSupplier(a, { name: 'Malwa', type: 'company' });
  return { a, branchId, phone, customerId, supplierId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function receive(s: Shop, qty: number, rate = 6000) {
  const total = qty * rate;
  await buying.saveReceipt(s.a, { id: newId(), branchId: s.branchId, supplierId: s.supplierId, lines: [{ itemId: s.phone, qty, rate, taxRate: 0 }], expectedTotal: total }, true);
}
/** A submitted bill for `qty` phones: Rs 100 each plus 18% tax, less an optional percentage off the line. */
async function sell(s: Shop, qty: number, percentOff = 0) {
  const net = qty * 10000 * (1 - percentOff / 100);
  const total = net + Math.round(net * 0.18);
  const id = newId();
  await selling.saveInvoice(s.a, { id, branchId: s.branchId, customerId: s.customerId, ...none, lines: [{ itemId: s.phone, qty, discountType: 'percent', discountValue: percentOff * 100 }], expectedTotal: total }, true);
  return { id, total };
}
const pay = (s: Shop, amount: number, id = newId()): selling.PaymentInput =>
  ({ id, branchId: s.branchId, partyType: 'customer', partyId: s.customerId, mode: 'upi', receivedAt: today, amount, allocations: [] });
const onHand = async (s: Shop) => (await stock.stockOf(s.a, s.phone)).reduce((n, r) => n + Number(r.qty), 0);
const owed = async (s: Shop) => Number((await selling.outstandingByCustomer(s.a)).find((r) => r.customerId === s.customerId)?.outstanding ?? 0);
async function returnOne(s: Shop, invoiceId: string) {
  const id = newId();
  const [row] = await admin`select id from invoice_lines where invoice_id = ${invoiceId}`;
  await selling.saveReturn(s.a, { id, invoiceId, lines: [{ invoiceLineId: row!.id as string, qty: 1 }] });
  return { id };
}
async function expectBooksToBalance(s: Shop) {
  const [sum] = await admin`select coalesce(sum(l.debit), 0)::bigint as debit, coalesce(sum(l.credit), 0)::bigint as credit
    from journal_lines l join journal_entries e on e.id = l.journal_entry_id where e.business_id = ${s.a.businessId} and e.status = 'submitted'`;
  expect(Number(sum!.debit)).toBe(Number(sum!.credit));
  const sheet = await accounts.balanceSheet(s.a, today);
  expect(sheet.difference).toBe(0);
}

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
});

describe('payments', () => {
  it('ignores drafts and subtracts returns when working out what a bill still owes', async () => {
    const s = await shop();
    await receive(s, 5);
    const bill = await sell(s, 2);
    await selling.savePayment(s.a, { ...pay(s, 10000), allocations: [{ targetType: 'invoice', targetId: bill.id, amount: 10000 }] }, false);
    expect(await owed(s)).toBe(bill.total);
    await returnOne(s, bill.id);
    const [open] = await selling.openInvoices(s.a, s.customerId);
    expect(open!.outstanding).toBe(await owed(s));
    await expect(selling.savePayment(s.a, pay(s, bill.total), true)).resolves.toBeTruthy();
    expect(await selling.openInvoices(s.a, s.customerId)).toEqual([]);
  });

  it('submits a payment against a bill and lowers what is owed', async () => {
    const s = await shop();
    await receive(s, 5);
    const bill = await sell(s, 2);
    const draft = pay(s, 10000);
    await selling.savePayment(s.a, draft, false);
    await selling.savePayment(s.a, draft, true);
    expect((await selling.getPayment(s.a, draft.id))!.payment.status).toBe('submitted');
    expect(await owed(s)).toBe(bill.total - 10000);
    await expect(selling.savePayment(s.a, draft, true)).rejects.toThrow('alreadySubmitted');
    await expectBooksToBalance(s);
    await selling.cancelPayment(s.a, draft.id);
    expect(await owed(s)).toBe(bill.total);
    await expectBooksToBalance(s);
  });
  it('refuses to apply more than a bill still owes', async () => {
    const s = await shop();
    await receive(s, 5);
    const bill = await sell(s, 1);
    const over = { ...pay(s, bill.total + 100), allocations: [{ targetType: 'invoice' as const, targetId: bill.id, amount: bill.total + 100 }] };
    await expect(selling.savePayment(s.a, over, true)).rejects.toThrow('overApplied');
    expect(await owed(s)).toBe(bill.total);
  });
});

describe('stock', () => {
  it('rises on a receipt, falls on a bill and comes back on a return', async () => {
    const s = await shop();
    await receive(s, 5);
    expect(await onHand(s)).toBe(5);
    const bill = await sell(s, 2);
    expect(await onHand(s)).toBe(3);
    await returnOne(s, bill.id);
    expect(await onHand(s)).toBe(4);
  });
  it('refuses a bill for more than is on the shelf', async () => {
    const s = await shop();
    await receive(s, 1);
    await expect(sell(s, 2)).rejects.toThrow('insufficientStock');
    expect(await onHand(s)).toBe(1);
  });
  it('values stock at the average rate paid', async () => {
    const s = await shop();
    await receive(s, 10, 6000);
    await receive(s, 10, 8000);
    await sell(s, 5);
    const [row] = (await stock.stockValuation(s.a)).filter((r) => r.itemId === s.phone && Number(r.qty) !== 0);
    expect([Number(row!.qty), Number(row!.value)]).toEqual([15, 15 * 7000]);
  });
  it('stores a reorder level of 5 as 5', async () => {
    const s = await shop();
    const id = await stock.saveItem(s.a, { name: 'Cable', sku: newId(), barcode: '', unit: '', price: '10', taxRate: '0', reorderLevel: '5' });
    expect(Number((await stock.getItem(s.a, id))!.reorderLevel)).toBe(5);
  });
});

describe('books', () => {
  it('balance after receipt, bill, payment and return', async () => {
    const s = await shop();
    await receive(s, 5);
    const bill = await sell(s, 2);
    await selling.savePayment(s.a, pay(s, 5000), true);
    const back = await returnOne(s, bill.id);
    await expectBooksToBalance(s);
    await selling.cancelReturn(s.a, back.id);
    await expectBooksToBalance(s);
  });
  it('takes a return against a discounted bill', async () => {
    const s = await shop();
    await receive(s, 5);
    const bill = await sell(s, 2, 10);
    await returnOne(s, bill.id);
    expect(await owed(s)).toBe(bill.total / 2);
    await expectBooksToBalance(s);
  });
});

describe('printed bill', () => {
  it('prints every line', () => {
    const html = render(INVOICE_A4_HTML, {
      business: {}, branch: {}, invoice: {}, customer: null,
      lines: [{ index: 1, name: 'Redmi Note 14', qty: 2, price: 1599900, total: 3199800 }],
    }, { money: (v) => `Rs ${Number(v) / 100}` });
    for (const text of ['Redmi Note 14', 'Rs 15999', 'Rs 31998']) expect(html).toContain(text);
  });
});
