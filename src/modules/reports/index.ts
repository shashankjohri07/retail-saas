import { and, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { invoiceLines, invoices, items, paymentParts, payments, purchaseReceipts, stockMoves, suppliers } from '@/db/schema';
import { act, type Actor, type Caller } from '@/modules/platform';

const inMyBranches = (actor: Actor, col: typeof invoices.branchId) =>
  actor.branchIds.length ? inArray(col, actor.branchIds) : undefined;

/** Starts of today, this week (Mon), and this month in the business timezone. */
function ranges(timezone: string) {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const [y, m, d] = [Number(parts.year), Number(parts.month), Number(parts.day)];
  const today = new Date(Date.UTC(y, m - 1, d));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday ?? 'Mon');
  const weekStart = new Date(today); weekStart.setUTCDate(today.getUTCDate() - ((weekday + 6) % 7));
  const monthStart = new Date(Date.UTC(y, m - 1, 1));
  return { today, weekStart, monthStart };
}

export const dashboard = (caller: Caller, timezone: string) =>
  act(caller, 'invoice.read', async (actor) => {
    const { today, weekStart, monthStart } = ranges(timezone);
    const branchFilter = inMyBranches(actor, invoices.branchId);
    const salesSince = (since: Date) => actor.tx.select({
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${invoices.total} * ${invoices.exchangeRate}), 0)::bigint`,
    }).from(invoices).where(and(eq(invoices.status, 'submitted'), gte(invoices.submittedAt, since), branchFilter));
    const [day, week, month] = await Promise.all([salesSince(today), salesSince(weekStart), salesSince(monthStart)]);
    const [drafts] = await actor.tx.select({ count: sql<number>`count(*)::int` }).from(invoices)
      .where(and(eq(invoices.status, 'draft'), branchFilter));
    const low = await actor.tx.select({ count: sql<number>`count(distinct ${items.id})::int` })
      .from(items).leftJoin(stockMoves, and(eq(stockMoves.itemId, items.id),
        actor.branchIds.length ? inArray(stockMoves.branchId, actor.branchIds) : undefined))
      .where(and(eq(items.disabled, false), eq(items.isStockItem, true), isNotNull(items.reorderLevel)))
      .groupBy(items.id, items.reorderLevel)
      .having(sql`coalesce(sum(${stockMoves.qty}), 0) < ${items.reorderLevel}`);
    return {
      today: day[0] ?? { count: 0, total: 0 },
      week: week[0] ?? { count: 0, total: 0 },
      month: month[0] ?? { count: 0, total: 0 },
      drafts: drafts?.count ?? 0,
      lowStock: low.length,
    };
  });

const rangeInput = z.object({ from: z.iso.date(), to: z.iso.date() });
export type DateRange = z.input<typeof rangeInput>;

/** Submitted sales grouped by day (business timezone) for a range. */
export const salesByDay = (caller: Caller, timezone: string, range: DateRange) =>
  act(caller, 'invoice.read', async (actor) => {
    const { from, to } = rangeInput.parse(range);
    const branchFilter = inMyBranches(actor, invoices.branchId);
    const day = sql<string>`to_char(${invoices.submittedAt} at time zone ${timezone}, 'YYYY-MM-DD')`;
    return actor.tx.select({
      day: day.as('day'),
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${invoices.total}), 0)::bigint`,
    }).from(invoices)
      .where(and(eq(invoices.status, 'submitted'),
        gte(sql`(${invoices.submittedAt} at time zone ${timezone})::date`, from),
        lte(sql`(${invoices.submittedAt} at time zone ${timezone})::date`, to),
        branchFilter))
      .groupBy(sql`day`)
      .orderBy(desc(sql`day`));
  });

/** Submitted payments received by mode in a range (customer payments only). */
export const paymentModeSplit = (caller: Caller, range: DateRange) =>
  act(caller, 'payment.read', async (actor) => {
    const { from, to } = rangeInput.parse(range);
    const branchFilter = actor.branchIds.length ? inArray(payments.branchId, actor.branchIds) : undefined;
    // A split payment counts each mode's share; others count whole under their one mode.
    const mode = sql<typeof payments.$inferSelect.mode>`coalesce(${paymentParts.mode}, ${payments.mode})`;
    const amount = sql`coalesce(${paymentParts.amount}, ${payments.amount})`;
    return actor.tx.select({
      mode,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${amount}), 0)::bigint`,
    }).from(payments)
      .leftJoin(paymentParts, eq(paymentParts.paymentId, payments.id))
      .where(and(eq(payments.status, 'submitted'), eq(payments.partyType, 'customer'),
        gte(sql`${payments.receivedAt}::date`, from),
        lte(sql`${payments.receivedAt}::date`, to),
        branchFilter))
      .groupBy(mode).orderBy(desc(sql`sum(${amount})`));
  });

/** Top items by sold quantity and revenue in a range. */
export const topItems = (caller: Caller, range: DateRange, limit = 20) =>
  act(caller, 'invoice.read', async (actor) => {
    const { from, to } = rangeInput.parse(range);
    const branchFilter = inMyBranches(actor, invoices.branchId);
    return actor.tx.select({
      itemId: invoiceLines.itemId, name: invoiceLines.name, sku: invoiceLines.sku, unit: invoiceLines.unit,
      qty: sql<string>`sum(${invoiceLines.qty})::numeric(14,3)`,
      revenue: sql<number>`coalesce(sum(${invoiceLines.total}), 0)::bigint`,
    }).from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .where(and(eq(invoices.status, 'submitted'),
        gte(sql`(${invoices.submittedAt} at time zone 'UTC')::date`, from),
        lte(sql`(${invoices.submittedAt} at time zone 'UTC')::date`, to),
        branchFilter))
      .groupBy(invoiceLines.itemId, invoiceLines.name, invoiceLines.sku, invoiceLines.unit)
      .orderBy(desc(sql`sum(${invoiceLines.total})`)).limit(limit);
  });

/** Items whose on-hand (summed across the caller's branches) is below their reorder level. */
export const lowStock = (caller: Caller) =>
  act(caller, 'item.read', (actor) =>
    actor.tx.select({
      itemId: items.id, name: items.name, sku: items.sku, unit: items.unit,
      reorderLevel: items.reorderLevel,
      onHand: sql<string>`coalesce(sum(${stockMoves.qty}), 0)::numeric(14,3)`,
    }).from(items)
      .leftJoin(stockMoves, and(eq(stockMoves.itemId, items.id),
        actor.branchIds.length ? inArray(stockMoves.branchId, actor.branchIds) : undefined))
      .where(and(eq(items.disabled, false), eq(items.isStockItem, true), isNotNull(items.reorderLevel)))
      .groupBy(items.id, items.name, items.sku, items.unit, items.reorderLevel)
      .having(sql`coalesce(sum(${stockMoves.qty}), 0) < ${items.reorderLevel}`)
      .orderBy(items.name));

/** Submitted purchases grouped by day. */
export const purchasesByDay = (caller: Caller, timezone: string, range: DateRange) =>
  act(caller, 'receipt.read', async (actor) => {
    const { from, to } = rangeInput.parse(range);
    const branchFilter = actor.branchIds.length ? inArray(purchaseReceipts.branchId, actor.branchIds) : undefined;
    const day = sql<string>`to_char(${purchaseReceipts.submittedAt} at time zone ${timezone}, 'YYYY-MM-DD')`;
    return actor.tx.select({
      day: day.as('day'),
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${purchaseReceipts.total}), 0)::bigint`,
    }).from(purchaseReceipts)
      .where(and(eq(purchaseReceipts.status, 'submitted'),
        gte(sql`(${purchaseReceipts.submittedAt} at time zone ${timezone})::date`, from),
        lte(sql`(${purchaseReceipts.submittedAt} at time zone ${timezone})::date`, to),
        branchFilter))
      .groupBy(sql`day`)
      .orderBy(desc(sql`day`));
  });

/** Purchases grouped by supplier. */
export const purchasesBySupplier = (caller: Caller, range: DateRange, limit = 20) =>
  act(caller, 'receipt.read', async (actor) => {
    const { from, to } = rangeInput.parse(range);
    const branchFilter = actor.branchIds.length ? inArray(purchaseReceipts.branchId, actor.branchIds) : undefined;
    return actor.tx.select({
      supplierId: purchaseReceipts.supplierId,
      name: sql<string>`coalesce(${purchaseReceipts.supplierName}, ${suppliers.name}, '—')`,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${purchaseReceipts.total}), 0)::bigint`,
    }).from(purchaseReceipts)
      .leftJoin(suppliers, eq(suppliers.id, purchaseReceipts.supplierId))
      .where(and(eq(purchaseReceipts.status, 'submitted'),
        gte(sql`(${purchaseReceipts.submittedAt} at time zone 'UTC')::date`, from),
        lte(sql`(${purchaseReceipts.submittedAt} at time zone 'UTC')::date`, to),
        branchFilter))
      .groupBy(purchaseReceipts.supplierId, purchaseReceipts.supplierName, suppliers.name)
      .orderBy(desc(sql`sum(${purchaseReceipts.total})`)).limit(limit);
  });
