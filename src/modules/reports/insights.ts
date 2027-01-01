import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { dayIn } from '@/lib/day';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';

const ownBranches = (actor: Actor, column: SQL) =>
  actor.branchIds.length ? sql`${column} in ${actor.branchIds}` : sql`true`;

const localDay = (column: SQL, timezone: string) => sql`(${column} at time zone ${timezone})::date`;

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

// ---------------------------------------------------------------- stock age

/** Upper edge of each age bucket in days; the last bucket has none. */
export const AGE_BUCKETS = [30, 60, 90, 180] as const;

export type AgedStock = {
  itemId: string; item: string; sku: string; unit: string; branchId: string; branch: string;
  qty: number;
  /** At moving-average cost, in paise. */
  value: number;
  /** Quantity on hand in each age bucket, youngest first. */
  buckets: number[];
  /** Age in days of the oldest unit still on hand. */
  oldest: number;
  /** Days since it last sold here; null if it never has. */
  idle: number | null;
};

const bucketOf = (age: number) => {
  const i = AGE_BUCKETS.findIndex((edge) => age <= edge);
  return i === -1 ? AGE_BUCKETS.length : i;
};

/**
 * What is on the shelf and how long it has been there, first in first out: the units left
 * are taken to be the most recently received ones. Cancelled receipts and cancelled sales
 * are ignored, and a customer return does not make old stock young again.
 */
export const stockAge = (caller: Caller, timezone: string) =>
  act(caller, 'stock.read', async (actor): Promise<AgedStock[]> => {
    const today = dayIn(timezone);
    const rows = await actor.tx.execute(sql`
      with moves as (
        select * from stock_moves m where ${ownBranches(actor, sql`m.branch_id`)}
      ), on_hand as (
        select item_id, branch_id, sum(qty) as qty, sum(qty * cost_per_unit) as value
        from moves group by item_id, branch_id having sum(qty) > 0
      ), received as (
        select m.item_id, m.branch_id, m.qty, ${localDay(sql`m.created_at`, timezone)} as day,
          sum(m.qty) over (partition by m.item_id, m.branch_id order by m.created_at desc, m.id desc) - m.qty as newer
        from moves m
        where m.qty > 0 and m.reason in ('receive', 'opening', 'adjust', 'transfer_in')
          and not exists (select 1 from moves c where c.reason = 'receive_cancel' and c.ref_id = m.ref_id and c.item_id = m.item_id)
      ), sold as (
        select m.item_id, m.branch_id, max(${localDay(sql`m.created_at`, timezone)}) as day
        from moves m
        where m.reason = 'sale'
          and not exists (select 1 from moves c where c.reason = 'sale_cancel' and c.ref_id = m.ref_id and c.item_id = m.item_id)
        group by m.item_id, m.branch_id
      )
      select i.id as item_id, i.name as item, i.sku, i.unit, b.id as branch_id, b.name as branch,
        h.qty, h.value, to_char(s.day, 'YYYY-MM-DD') as last_sold,
        to_char(r.day, 'YYYY-MM-DD') as received_day, least(r.qty, h.qty - r.newer) as part
      from on_hand h
      join items i on i.id = h.item_id and not i.disabled
      join branches b on b.id = h.branch_id
      left join sold s on s.item_id = h.item_id and s.branch_id = h.branch_id
      left join received r on r.item_id = h.item_id and r.branch_id = h.branch_id and r.newer < h.qty
      order by i.name, b.name, r.day desc`);

    const found = new Map<string, AgedStock & { unplaced: number }>();
    for (const r of rows as unknown as Record<string, string | null>[]) {
      const key = `${r.item_id}:${r.branch_id}`;
      let row = found.get(key);
      if (!row) {
        row = {
          itemId: r.item_id!, item: r.item!, sku: r.sku!, unit: r.unit!, branchId: r.branch_id!, branch: r.branch!,
          qty: Number(r.qty), value: Math.round(Number(r.value)),
          buckets: Array<number>(AGE_BUCKETS.length + 1).fill(0), oldest: 0, unplaced: Number(r.qty),
          idle: r.last_sold ? daysBetween(r.last_sold, today) : null,
        };
        found.set(key, row);
      }
      if (r.part === null) continue;
      const age = daysBetween(r.received_day!, today);
      row.buckets[bucketOf(age)]! += Number(r.part);
      row.unplaced -= Number(r.part);
      row.oldest = Math.max(row.oldest, age);
    }
    // More on hand than was ever received (returns of goods sold below zero): count it with the oldest.
    return [...found.values()].map(({ unplaced, ...row }) => {
      if (unplaced > 0.0005) row.buckets[bucketOf(row.oldest)]! += unplaced;
      return row;
    });
  });

/** Stock that has sat for at least `days` and has not sold in that time, costliest first. */
export const deadAmong = (rows: AgedStock[], days: number) => rows
  .filter((r) => r.oldest >= days && (r.idle === null || r.idle >= days))
  .sort((a, b) => b.value - a.value);

export const deadStock = async (caller: Caller, timezone: string, days: number) => deadAmong(await stockAge(caller, timezone), days);

/** Value on hand in each age bucket, youngest first. */
export const valueByAge = (rows: AgedStock[]) => Array.from({ length: AGE_BUCKETS.length + 1 }, (_, i) =>
  Math.round(rows.reduce((s, r) => s + (r.value * r.buckets[i]!) / r.qty, 0)));

// ---------------------------------------------------------------- customers

export type Segment = 'new' | 'regular' | 'occasional' | 'lapsed';

/** Lapsed: nothing for 90 days. New: first bill within 30. Regular: 3 or more bills in 90. */
export const segmentOf = (firstAge: number, lastAge: number, recentBills: number): Segment => {
  if (lastAge > 90) return 'lapsed';
  if (firstAge <= 30) return 'new';
  return recentBills >= 3 ? 'regular' : 'occasional';
};

export type CustomerProfile = {
  id: string; name: string; phone: string | null; segment: Segment;
  bills: number;
  /** Bills less returns, in the business's currency. */
  spent: number;
  averageBill: number;
  firstDay: string; lastDay: string; idle: number;
  /** Typical days between visits; null until there are two visit days. */
  gap: number | null;
};

const profiles = async (actor: Actor, timezone: string, customerId?: string): Promise<CustomerProfile[]> => {
  const today = dayIn(timezone);
  const only = customerId ? sql`c.id = ${customerId}` : sql`true`;
  const rows = await actor.tx.execute(sql`
    with bills as (
      select i.customer_id, round(i.total * i.exchange_rate) as total, ${localDay(sql`i.submitted_at`, timezone)} as day
      from invoices i where i.status = 'submitted' and i.customer_id is not null and ${ownBranches(actor, sql`i.branch_id`)}
    ), back as (
      select r.customer_id, sum(round(r.total * i.exchange_rate)) as total
      from sales_returns r join invoices i on i.id = r.invoice_id
      where r.status = 'submitted' and ${ownBranches(actor, sql`r.branch_id`)}
      group by r.customer_id
    )
    select c.id, c.name, c.phone, count(*)::int as bills, sum(b.total) as billed, coalesce(max(back.total), 0) as returned,
      to_char(min(b.day), 'YYYY-MM-DD') as first_day, to_char(max(b.day), 'YYYY-MM-DD') as last_day,
      count(distinct b.day)::int as visits,
      count(*) filter (where b.day > ${today}::date - 90)::int as recent
    from customers c
    join bills b on b.customer_id = c.id
    left join back on back.customer_id = c.id
    where ${only}
    group by c.id, c.name, c.phone`);

  return (rows as unknown as Record<string, string | number | null>[]).map((r) => {
    const firstDay = String(r.first_day);
    const lastDay = String(r.last_day);
    const idle = daysBetween(lastDay, today);
    const visits = Number(r.visits);
    const spent = Number(r.billed) - Number(r.returned);
    return {
      id: String(r.id), name: String(r.name), phone: r.phone === null ? null : String(r.phone),
      segment: segmentOf(daysBetween(firstDay, today), idle, Number(r.recent)),
      bills: Number(r.bills), spent, averageBill: Math.round(spent / Number(r.bills)),
      firstDay, lastDay, idle,
      gap: visits > 1 ? Math.round(daysBetween(firstDay, lastDay) / (visits - 1)) : null,
    };
  });
};

/** Every customer who has bought something, biggest spender first. */
export const customerProfiles = (caller: Caller, timezone: string) =>
  act(caller, 'invoice.read', async (actor) => {
    assertCan(actor, 'customer.read');
    return (await profiles(actor, timezone)).sort((a, b) => b.spent - a.spent);
  });

/** One customer's buying habits; null if they have no bill yet. */
export const customerProfile = (caller: Caller, timezone: string, customerId: string) =>
  act(caller, 'invoice.read', async (actor) => {
    assertCan(actor, 'customer.read');
    const id = z.uuid().parse(customerId);
    const [profile] = await profiles(actor, timezone, id);
    if (!profile) return null;
    const items = await actor.tx.execute(sql`
      with lines as (
        select l.item_id, l.name, l.unit, l.qty, round(l.total * i.exchange_rate) as total
        from invoice_lines l join invoices i on i.id = l.invoice_id
        where i.status = 'submitted' and i.customer_id = ${id} and ${ownBranches(actor, sql`i.branch_id`)}
        union all
        select l.item_id, l.name, l.unit, -l.qty, -round(l.total * i.exchange_rate)
        from sales_return_lines l join sales_returns r on r.id = l.return_id join invoices i on i.id = r.invoice_id
        where r.status = 'submitted' and r.customer_id = ${id} and ${ownBranches(actor, sql`r.branch_id`)}
      )
      select item_id, max(name) as name, max(unit) as unit, sum(qty) as qty, sum(total) as total
      from lines group by item_id having sum(qty) > 0 order by sum(total) desc limit 5`);
    return {
      ...profile,
      items: (items as unknown as Record<string, string>[]).map((r) => ({
        itemId: r.item_id!, name: r.name!, unit: r.unit!, qty: Number(r.qty), total: Number(r.total),
      })),
    };
  });

// ---------------------------------------------------------------- trends

export type Totals = { sales: number; bills: number; purchases: number };
export type MonthTotals = Totals & { month: string };

/** The month `back` months before the one holding `day`, as YYYY-MM. */
const monthBefore = (day: string, back: number) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 - back, 1)).toISOString().slice(0, 7);

type DayTotals = Totals & { day: string };

const sum = (days: DayTotals[]): Totals => days.reduce(
  (s, d) => ({ sales: s.sales + d.sales, bills: s.bills + d.bills, purchases: s.purchases + d.purchases }),
  { sales: 0, bills: 0, purchases: 0 });

/**
 * The last 12 months, and this month so far against the same number of days last month and
 * last year, so a half-finished month is never compared with a full one.
 */
export function summarise(days: DayTotals[], today: string) {
  const dayOfMonth = today.slice(8);
  const of = (month: string, upTo = '31') => sum(days.filter((d) => d.day.startsWith(month) && d.day.slice(8) <= upTo));
  const months: (MonthTotals & { yearAgo: number })[] = Array.from({ length: 12 }, (_, i) => {
    const month = monthBefore(today, 11 - i);
    return { month, ...of(month), yearAgo: of(monthBefore(today, 23 - i)).sales };
  });
  // At a month's end the whole earlier month is the fair match (28 Feb against all of January).
  const isMonthEnd = new Date(Date.parse(today) + DAY).toISOString().slice(8, 10) === '01';
  const upTo = isMonthEnd ? '31' : dayOfMonth;
  return {
    months,
    soFar: of(monthBefore(today, 0)),
    lastMonth: of(monthBefore(today, 1), upTo),
    lastYear: of(monthBefore(today, 12), upTo),
  };
}

/** Percentage change, or null when there is nothing to compare with. */
export const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

export const trends = (caller: Caller, timezone: string, withPurchases: boolean) =>
  act(caller, 'invoice.read', async (actor) => {
    const today = dayIn(timezone);
    const from = `${monthBefore(today, 23)}-01`;
    const sales = await actor.tx.execute(sql`
      with entries as (
        select ${localDay(sql`i.submitted_at`, timezone)} as day, round(i.total * i.exchange_rate) as sales, 1 as bills
        from invoices i where i.status = 'submitted' and ${ownBranches(actor, sql`i.branch_id`)}
        union all
        select ${localDay(sql`r.created_at`, timezone)}, -round(r.total * i.exchange_rate), 0
        from sales_returns r join invoices i on i.id = r.invoice_id
        where r.status = 'submitted' and ${ownBranches(actor, sql`r.branch_id`)}
      )
      select to_char(day, 'YYYY-MM-DD') as day, sum(sales) as sales, sum(bills) as bills, 0 as purchases
      from entries where day between ${from}::date and ${today}::date group by day`);
    if (withPurchases) assertCan(actor, 'receipt.read');
    const bought = withPurchases
      ? await actor.tx.execute(sql`
          select to_char(${localDay(sql`p.submitted_at`, timezone)}, 'YYYY-MM-DD') as day, 0 as sales, 0 as bills, sum(p.total) as purchases
          from purchase_receipts p
          where p.status = 'submitted' and ${ownBranches(actor, sql`p.branch_id`)}
            and ${localDay(sql`p.submitted_at`, timezone)} between ${from}::date and ${today}::date
          group by 1`)
      : [];
    const days = [...sales, ...bought].map((r) => ({
      day: String(r.day), sales: Number(r.sales), bills: Number(r.bills), purchases: Number(r.purchases),
    }));
    return summarise(days, today);
  });
