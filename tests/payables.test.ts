import { dayIn } from '@/lib/day';
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import * as accounts from '@/modules/accounts';
import * as expenses from '@/modules/accounts/expenses';
import * as buying from '@/modules/buying';
import * as files from '@/modules/files';
import * as p from '@/modules/platform';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
const today = dayIn('Asia/Kolkata');

async function shop(timezone = 'Asia/Kolkata') {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const businessId = await p.createBusiness(userId, { name: 'Dues', country: 'IN', currency: 'INR', timezone, locale: 'en-IN' });
  const a: p.Caller = { userId, businessId };
  const branchId = (await selling.billingBranches(a))[0]!.id;
  const phone = await stock.saveItem(a, { name: 'Phone', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '0', isPurchaseItem: 'on' });
  const supplierId = await buying.saveSupplier(a, { name: 'Malwa', type: 'company' });
  return { a, branchId, phone, supplierId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function receive(s: Shop, total: number) {
  const id = newId();
  await buying.saveReceipt(s.a, { id, branchId: s.branchId, supplierId: s.supplierId, lines: [{ itemId: s.phone, qty: 1, rate: total, taxRate: 0 }], expectedTotal: total }, true);
  return id;
}
const paying = (s: Shop, amount: number, over: Partial<selling.PaymentInput> = {}): selling.PaymentInput =>
  ({ id: newId(), branchId: s.branchId, partyType: 'supplier', partyId: s.supplierId, mode: 'cash', receivedAt: today, amount, allocations: [], ...over });
const dues = async (s: Shop) => Number((await selling.payablesBySupplier(s.a))[0]?.outstanding ?? 0);
const balance = async (s: Shop, code: string) => {
  const [r] = await admin`select coalesce(sum(l.debit - l.credit), 0)::bigint as net from journal_lines l
    join journal_entries e on e.id = l.journal_entry_id and e.status = 'submitted'
    join accounts a on a.id = l.account_id where e.business_id = ${s.a.businessId} and a.code = ${code}`;
  return Number(r!.net);
};

beforeAll(async () => { await migrate(process.env.DATABASE_ADMIN_URL!); });

describe('supplier payments', () => {
  it('pays the oldest receipt first, lowers dues and posts to creditors and cash', async () => {
    const s = await shop();
    const first = await receive(s, 30000);
    await receive(s, 50000);
    const pay = paying(s, 40000);
    await selling.savePayment(s.a, pay, true);
    const { allocations } = (await selling.getPayment(s.a, pay.id))!;
    expect(allocations.find((a) => a.targetId === first)!.amount).toBe(30000);
    expect(await dues(s)).toBe(40000);
    expect(await balance(s, accounts.SYSTEM.CREDITORS)).toBe(-40000);
    expect(await balance(s, accounts.SYSTEM.CASH)).toBe(-40000);
    expect((await accounts.balanceSheet(s.a, today)).difference).toBe(0);
    await selling.cancelPayment(s.a, pay.id);
    expect(await dues(s)).toBe(80000);
    expect(await balance(s, accounts.SYSTEM.CASH)).toBe(0);
  });

  it('does not count a draft as paid, and keeps its bill visible', async () => {
    const s = await shop();
    const receipt = await receive(s, 30000);
    await selling.savePayment(s.a, paying(s, 30000, { allocations: [{ targetType: 'receipt', targetId: receipt, amount: 30000 }] }), false);
    expect(await dues(s)).toBe(30000);
    expect((await selling.openReceipts(s.a, s.supplierId)).map((r) => r.outstanding)).toEqual([30000]);
  });

  it('refuses to apply more than is due, or to another supplier’s receipt', async () => {
    const s = await shop();
    const receipt = await receive(s, 30000);
    const other = await buying.saveSupplier(s.a, { name: 'Other', type: 'company' });
    const to = (amount: number) => [{ targetType: 'receipt' as const, targetId: receipt, amount }];
    await expect(selling.savePayment(s.a, paying(s, 40000, { allocations: to(40000) }), true)).rejects.toThrow('overApplied');
    await expect(selling.savePayment(s.a, paying(s, 30000, { partyId: other, allocations: to(30000) }), true)).rejects.toThrow('overApplied');
  });
});

describe('expenses', () => {
  const spend = async (s: Shop, amount: number, category = 'Rent') => {
    const id = newId();
    const accountId = (await expenses.expenseCategories(s.a)).find((c) => c.name === category)!.id;
    await expenses.saveExpense(s.a, { id, branchId: s.branchId, accountId, amount, mode: 'upi', spentOn: today, paidTo: '', reference: '', notes: '' });
    return id;
  };

  it('posts to the category and bank, lowers profit, and cancels cleanly', async () => {
    const s = await shop();
    const id = await spend(s, 500000);
    expect((await accounts.profitAndLoss(s.a, today, today)).netProfit).toBe(-500000);
    expect(await balance(s, accounts.SYSTEM.BANK)).toBe(-500000);
    await expect(admin`update expenses set amount = 1 where id = ${id}`).rejects.toThrow('cannot be changed');
    await expenses.cancelExpense(s.a, id);
    expect((await accounts.profitAndLoss(s.a, today, today)).netProfit).toBe(0);
    expect((await accounts.trialBalance(s.a, today, today)).reduce((n, r) => n + Number(r.debit), 0)).toBe(0);
  });

  it('leaves entries outside the chosen dates out of profit and loss and trial balance', async () => {
    const s = await shop();
    await spend(s, 700);
    const past = ['2000-01-01', '2000-01-31'] as const;
    expect((await accounts.profitAndLoss(s.a, ...past)).totalExpense).toBe(0);
    expect((await accounts.trialBalance(s.a, ...past)).reduce((n, r) => n + Number(r.debit), 0)).toBe(0);
  });

  it('adds a category once, and never offers stock purchases', async () => {
    const s = await shop();
    await expenses.addExpenseCategory(s.a, 'Tea');
    await expect(expenses.addExpenseCategory(s.a, 'tea')).rejects.toThrow('duplicate');
    await spend(s, 2000, 'Tea');
    expect((await expenses.expenseCategories(s.a)).map((c) => c.name)).not.toContain('Purchases');
  });

  it('accepts a bill photo on an expense', async () => {
    const s = await shop();
    const id = await spend(s, 100);
    await files.uploadFile(s.a, { refType: 'expense', refId: id, filename: 'bill.txt', mimeType: 'text/plain', content: Buffer.from('x') });
    expect(await files.listFiles(s.a, 'expense', id)).toHaveLength(1);
  });
});

describe('unsold stock', () => {
  it('is not counted as a cost until it is sold, and the balance sheet still agrees', async () => {
    const s = await shop();
    await receive(s, 30000);
    const pl = await accounts.profitAndLoss(s.a, today, today);
    expect(pl.netProfit).toBe(0);
    const sheet = await accounts.balanceSheet(s.a, today);
    expect(sheet.asset.find((r) => r.name === 'Stock in hand')!.balance).toBe(30000);
    expect(sheet.difference).toBe(0);
  });
});

describe('dates', () => {
  // At any moment, at least one of these two zones is on a different date from UTC.
  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('books a receipt on the business date in %s', async (timezone) => {
    const s = await shop(timezone);
    await receive(s, 30000);
    const day = dayIn(timezone);
    expect((await accounts.profitAndLoss(s.a, day, day)).netProfit).toBe(0);
    expect((await accounts.balanceSheet(s.a, day)).difference).toBe(0);
    const [entry] = await admin`select posting_date::text as day from journal_entries where business_id = ${s.a.businessId}`;
    expect(entry!.day).toBe(day);
  });
});
