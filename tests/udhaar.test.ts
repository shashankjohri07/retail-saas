import { dayIn } from '@/lib/day';
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import * as accounts from '@/modules/accounts';
import * as p from '@/modules/platform';
import * as reports from '@/modules/reports';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
const today = dayIn('Asia/Kolkata');

async function shop() {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const businessId = await p.createBusiness(userId, { name: 'Khata', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' });
  const a: p.Caller = { userId, businessId };
  const branchId = (await selling.billingBranches(a))[0]!.id;
  const item = await stock.saveItem(a, { name: 'Bag', sku: newId(), barcode: '', unit: '', price: '500', taxRate: '0', isPurchaseItem: 'on', allowNegativeStock: 'on' });
  const customerId = await selling.saveCustomer(a, { name: 'Ramesh', type: 'individual' });
  return { a, branchId, item, customerId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** A submitted Rs 500 bill. */
async function bill(s: Shop, customerId: string | null, received?: selling.Tender) {
  const id = newId();
  await selling.saveInvoice(s.a, { id, branchId: s.branchId, customerId, discountType: 'percent', discountValue: 0, lines: [{ itemId: s.item, qty: 1, discountType: 'percent', discountValue: 0 }], expectedTotal: 50000, received }, true);
  return id;
}
const balance = async (s: Shop, code: string) => {
  const [r] = await admin`select coalesce(sum(l.debit - l.credit), 0)::bigint as net from journal_lines l
    join journal_entries e on e.id = l.journal_entry_id and e.status = 'submitted'
    join accounts a on a.id = l.account_id where e.business_id = ${s.a.businessId} and a.code = ${code}`;
  return Number(r!.net);
};
const books = (s: Shop) => Promise.all([accounts.SYSTEM.CASH, accounts.SYSTEM.BANK, accounts.SYSTEM.DEBTORS].map((c) => balance(s, c)));
const cash = (amount: number) => [{ mode: 'cash' as const, amount }];
const later = (s: Shop, amount: number) => selling.savePayment(s.a, { id: newId(), branchId: s.branchId, partyType: 'customer', partyId: s.customerId, mode: 'cash', receivedAt: today, amount, allocations: [] }, true);

beforeAll(async () => { await migrate(process.env.DATABASE_ADMIN_URL!); });

describe('udhaar', () => {
  it('follows 500 paid back as 200, 200 and 100', async () => {
    const s = await shop();
    const id = await bill(s, s.customerId, []);
    for (const [amount, due] of [[20000, 30000], [20000, 10000], [10000, 0]] as const) {
      await later(s, amount);
      expect((await selling.billPayments(s.a, id))!.due).toBe(due);
    }
    const account = (await selling.customerAccount(s.a, s.customerId))!;
    expect(account.entries.map((e) => e.balance)).toEqual([50000, 30000, 10000, 0]);
    expect(await books(s)).toEqual([50000, 0, 0]);
  });

  it('takes part cash, part UPI with the bill and keeps the rest as udhaar', async () => {
    const s = await shop();
    const id = await bill(s, s.customerId, [{ mode: 'cash', amount: 30000 }, { mode: 'upi', amount: 10000 }]);
    const found = (await selling.billPayments(s.a, id))!;
    expect([found.paid, found.due]).toEqual([40000, 10000]);
    expect(found.payments[0]!.parts).toHaveLength(2);
    expect(await books(s)).toEqual([30000, 10000, 10000]);
    const split = await reports.paymentModeSplit(s.a, { from: today, to: today });
    expect(split.map((r) => [r.mode, Number(r.total)])).toEqual([['cash', 30000], ['upi', 10000]]);
  });

  it('will not leave a walk-in with a balance, or take more than the bill', async () => {
    const s = await shop();
    await expect(bill(s, null, cash(40000))).rejects.toThrow('walkInCredit');
    await expect(bill(s, s.customerId, cash(60000))).rejects.toThrow('overReceived');
    expect(await books(s)).toEqual([0, 0, 0]);
  });

  it('records a walk-in split once, and gives it back when the bill is cancelled', async () => {
    const s = await shop();
    const id = await bill(s, null, [{ mode: 'cash', amount: 30000 }, { mode: 'card', amount: 20000 }]);
    expect(await books(s)).toEqual([30000, 20000, 0]);
    await selling.cancelInvoice(s.a, id);
    expect(await books(s)).toEqual([0, 0, 0]);
  });

  it('keeps a customer’s money as advance when their bill is cancelled', async () => {
    const s = await shop();
    const id = await bill(s, s.customerId, cash(50000));
    await selling.cancelInvoice(s.a, id);
    expect((await selling.customerAccount(s.a, s.customerId))!.balance).toBe(-50000);
  });

  it('keeps split payment rows unchangeable after submitting', async () => {
    const s = await shop();
    await bill(s, s.customerId, [{ mode: 'cash', amount: 100 }, { mode: 'upi', amount: 100 }]);
    await expect(admin`update payment_parts set amount = 1 where business_id = ${s.a.businessId}`).rejects.toThrow('cannot be changed');
  });
});
