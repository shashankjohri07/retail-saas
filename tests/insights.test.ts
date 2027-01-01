import postgres from 'postgres';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { dayIn } from '@/lib/day';
import { newId } from '@/lib/id';
import * as p from '@/modules/platform';
import * as reports from '@/modules/reports';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

// A replica session skips triggers, which is what lets a test move an issued bill into the past.
const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {}, connection: { session_replication_role: 'replica' } });
const ZONE = 'Asia/Kolkata';
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

async function shop() {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const businessId = await p.createBusiness(userId, { name: 'Insights', country: 'IN', currency: 'INR', timezone: ZONE, locale: 'en-IN' });
  const a: p.Caller = { userId, businessId };
  const branchId = (await selling.billingBranches(a))[0]!.id;
  const item = await stock.saveItem(a, { name: 'Bag', sku: newId(), barcode: '', unit: '', price: '500', taxRate: '0', isPurchaseItem: 'on', allowNegativeStock: 'on' });
  const customerId = await selling.saveCustomer(a, { name: 'Ramesh', type: 'individual' });
  return { a, branchId, item, customerId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

async function stockIn(s: Shop, qty: number, daysAgo: number) {
  await stock.postOpeningStock(s.a, { branchId: s.branchId, lines: [{ itemId: s.item, qty }] });
  await admin`update stock_moves set created_at = ${ago(daysAgo)} where id = (
    select id from stock_moves where business_id = ${s.a.businessId} order by created_at desc limit 1)`;
}

async function sell(s: Shop, qty: number, daysAgo: number) {
  const id = newId();
  await selling.saveInvoice(s.a, { id, branchId: s.branchId, customerId: s.customerId, discountType: 'percent', discountValue: 0, lines: [{ itemId: s.item, qty, discountType: 'percent', discountValue: 0 }], expectedTotal: 50000 * qty }, true);
  await admin`update invoices set submitted_at = ${ago(daysAgo)} where id = ${id}`;
  await admin`update stock_moves set created_at = ${ago(daysAgo)} where ref_id = ${id}`;
  return id;
}

beforeAll(async () => { await migrate(process.env.DATABASE_ADMIN_URL!); });

describe('stock ageing', () => {
  it('takes the oldest units as sold first', async () => {
    const s = await shop();
    await stockIn(s, 10, 200);
    await stockIn(s, 5, 10);
    await sell(s, 8, 1);
    const [row] = await reports.stockAge(s.a, ZONE);
    expect([row!.qty, row!.buckets, row!.oldest, row!.idle]).toEqual([7, [5, 0, 0, 0, 2], 200, 1]);
    expect(await reports.deadStock(s.a, ZONE, 90)).toEqual([]);
  });

  it('calls old unsold stock dead, and ignores a cancelled sale', async () => {
    const s = await shop();
    await stockIn(s, 4, 120);
    await selling.cancelInvoice(s.a, await sell(s, 1, 2));
    const [row] = await reports.deadStock(s.a, ZONE, 90);
    expect([row!.qty, row!.idle, row!.oldest]).toEqual([4, null, 120]);
    expect(await reports.deadStock(s.a, ZONE, 180)).toEqual([]);
  });
});

describe('customer profiles', () => {
  it('adds up what a customer bought and how often', async () => {
    const s = await shop();
    for (const day of [60, 40, 20]) await sell(s, 1, day);
    const profile = (await reports.customerProfile(s.a, ZONE, s.customerId))!;
    expect(profile).toMatchObject({ bills: 3, spent: 150000, averageBill: 50000, gap: 20, idle: 20, segment: 'regular' });
    expect(profile.items).toMatchObject([{ qty: 3, total: 150000 }]);
    expect(await reports.customerProfiles(s.a, ZONE)).toHaveLength(1);
  });

  it('sorts customers into segments', () => {
    expect([reports.segmentOf(10, 1, 5), reports.segmentOf(200, 91, 0), reports.segmentOf(200, 5, 3), reports.segmentOf(200, 40, 1)])
      .toEqual(['new', 'lapsed', 'regular', 'occasional']);
  });
});

describe('trends', () => {
  const day = (d: string, sales: number) => ({ day: d, sales, bills: 1, purchases: 0 });

  it('compares a part month with the same days earlier', () => {
    const t = reports.summarise([day('2027-01-02', 300), day('2026-12-01', 100), day('2026-12-20', 900), day('2026-01-02', 150)], '2027-01-02');
    expect([t.soFar.sales, t.lastMonth.sales, t.lastYear.sales]).toEqual([300, 100, 150]);
    expect(t.months).toHaveLength(12);
    expect(t.months.at(-2)).toMatchObject({ month: '2026-12', sales: 1000 });
    expect(t.months.at(-1)).toMatchObject({ month: '2027-01', sales: 300, yearAgo: 150 });
    expect(reports.change(300, 100)).toBe(200);
    expect(reports.change(300, 0)).toBeNull();
  });

  it('compares whole months at a month end', () => {
    expect(reports.summarise([day('2027-01-31', 500)], '2027-02-28').lastMonth.sales).toBe(500);
  });

  it('reads sales and purchases from the books', async () => {
    const s = await shop();
    await sell(s, 2, 0);
    const t = await reports.trends(s.a, ZONE, true);
    expect([t.soFar.sales, t.soFar.bills, t.months.at(-1)!.month]).toEqual([100000, 1, dayIn(ZONE).slice(0, 7)]);
  });
});

describe('home page totals', () => {
  it('starts the day, week and month at the business midnight', async () => {
    const s = await shop();
    const id = await sell(s, 1, 0);
    // 01:30 on Friday 1 January in India, still December in UTC.
    await admin`update invoices set submitted_at = '2026-12-31T20:00:00Z' where id = ${id}`;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T21:00:00Z') });
    try {
      const totals = await reports.dashboard(s.a, ZONE);
      expect([totals.today.count, totals.week.count, totals.month.count]).toEqual([1, 1, 1]);
    } finally {
      vi.useRealTimers();
    }
  });
});
