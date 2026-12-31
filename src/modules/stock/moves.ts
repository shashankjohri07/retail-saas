import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, items, stockMoves } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from '@/modules/platform';

export type Reason = 'sale' | 'sale_cancel' | 'sale_return' | 'sale_return_cancel' | 'receive' | 'receive_cancel' | 'adjust' | 'opening' | 'transfer_out' | 'transfer_in';
export type MoveLine = { branchId: string; itemId: string; qty: number; costPerUnit?: number };

/** Moving-average cost (paise/unit) for one item at one branch, from all prior moves. */
async function movingAvgCost(actor: Actor, itemId: string, branchId: string): Promise<number> {
  const [r] = await actor.tx.select({
    v: sql<string>`coalesce(sum(${stockMoves.qty} * ${stockMoves.costPerUnit}), 0)`,
    q: sql<string>`coalesce(sum(${stockMoves.qty}), 0)`,
  }).from(stockMoves).where(and(
    eq(stockMoves.businessId, actor.businessId),
    eq(stockMoves.itemId, itemId),
    eq(stockMoves.branchId, branchId),
  ));
  const q = Number(r?.q ?? 0);
  return q > 0 ? Math.round(Number(r?.v ?? 0) / q) : 0;
}

/** Cost of the original move being reversed (match by ref + item). Falls back to 0. */
async function originalCost(actor: Actor, refType: string, refId: string, itemId: string): Promise<number> {
  const [r] = await actor.tx.select({ c: stockMoves.costPerUnit }).from(stockMoves)
    .where(and(eq(stockMoves.refType, refType), eq(stockMoves.refId, refId), eq(stockMoves.itemId, itemId)))
    .orderBy(asc(stockMoves.createdAt)).limit(1);
  return Number(r?.c ?? 0);
}

async function resolveCost(actor: Actor, reason: Reason, ref: { type: string; id: string }, l: MoveLine): Promise<number> {
  if (l.costPerUnit !== undefined) return l.costPerUnit;
  if (reason === 'receive' || reason === 'opening') {
    const [i] = await actor.tx.select({ r: items.purchaseRate }).from(items).where(eq(items.id, l.itemId));
    return i?.r ?? 0;
  }
  if (reason === 'receive_cancel' || reason === 'sale_cancel' || reason === 'sale_return' || reason === 'sale_return_cancel' || reason === 'transfer_in') {
    return originalCost(actor, ref.type, ref.id, l.itemId);
  }
  // sale, adjust, transfer_out — use the current moving avg.
  return movingAvgCost(actor, l.itemId, l.branchId);
}

/**
 * Append-only: never update or delete. Called by services inside the caller's transaction
 * (billing posts here, for example), so permissions are the calling service's job.
 */
export async function postMoves(actor: Actor, reason: Reason, ref: { type: string; id: string }, lines: MoveLine[]) {
  if (!lines.length) return;
  const rows = await Promise.all(lines.map(async (l) => ({
    id: newId(), businessId: actor.businessId, branchId: l.branchId, itemId: l.itemId, qty: l.qty, reason,
    refType: ref.type, refId: ref.id, createdBy: actor.userId,
    costPerUnit: await resolveCost(actor, reason, ref, l),
  })));
  await actor.tx.insert(stockMoves).values(rows);
}

/** Current stock per branch for one item, newest branch first. */
export const stockOf = (caller: Caller, itemId: string) =>
  act(caller, 'stock.read', ({ tx }) =>
    tx.select({ branchId: branches.id, branch: branches.name, qty: sql<number>`coalesce(sum(${stockMoves.qty}), 0)::numeric(14,3)` })
      .from(branches).leftJoin(stockMoves, and(eq(stockMoves.branchId, branches.id), eq(stockMoves.itemId, itemId)))
      .groupBy(branches.id, branches.name).orderBy(branches.name));

/** The whole stock snapshot for the stock screen. */
export const stockOnHand = (caller: Caller) =>
  act(caller, 'stock.read', ({ tx }) =>
    tx.select({ itemId: items.id, item: items.name, sku: items.sku, unit: items.unit, branchId: branches.id, branch: branches.name, qty: sql<number>`coalesce(sum(${stockMoves.qty}), 0)::numeric(14,3)` })
      .from(items).crossJoin(branches).leftJoin(stockMoves, and(eq(stockMoves.itemId, items.id), eq(stockMoves.branchId, branches.id)))
      .where(and(eq(items.disabled, false))).groupBy(items.id, items.name, items.sku, items.unit, branches.id, branches.name)
      .orderBy(items.name, branches.name));

/** Per item/branch: qty on hand, value at moving-avg cost, average cost. */
export const stockValuation = (caller: Caller) =>
  act(caller, 'stock.read', ({ tx }) =>
    tx.select({
      itemId: items.id, item: items.name, sku: items.sku, unit: items.unit,
      branchId: branches.id, branch: branches.name,
      qty: sql<number>`coalesce(sum(${stockMoves.qty}), 0)::numeric(14,3)`,
      value: sql<number>`coalesce(sum(${stockMoves.qty} * ${stockMoves.costPerUnit}), 0)::bigint`,
    }).from(items).crossJoin(branches).leftJoin(stockMoves, and(eq(stockMoves.itemId, items.id), eq(stockMoves.branchId, branches.id)))
      .where(and(eq(items.disabled, false))).groupBy(items.id, items.name, items.sku, items.unit, branches.id, branches.name)
      .orderBy(items.name, branches.name));

/** Every move for one item (optionally one branch), oldest first, with running qty & cost. */
export const stockLedger = (caller: Caller, itemId: string, branchId?: string) =>
  act(caller, 'stock.read', ({ tx }) =>
    tx.select({
      id: stockMoves.id, branchId: stockMoves.branchId, branch: branches.name,
      reason: stockMoves.reason, refType: stockMoves.refType, refId: stockMoves.refId,
      qty: stockMoves.qty, costPerUnit: stockMoves.costPerUnit, createdAt: stockMoves.createdAt,
    }).from(stockMoves).innerJoin(branches, eq(branches.id, stockMoves.branchId))
      .where(and(eq(stockMoves.itemId, itemId), branchId ? eq(stockMoves.branchId, branchId) : sql`true`))
      .orderBy(asc(stockMoves.createdAt)));

const openingInput = z.object({ branchId: z.uuid(), lines: z.array(z.object({ itemId: z.uuid(), qty: z.number().positive().max(100_000) })).min(1).max(500) });
export type OpeningInput = z.input<typeof openingInput>;

export const postOpeningStock = (caller: Caller, input: OpeningInput) =>
  act(caller, 'stock.adjust', async (actor) => {
    const data = openingInput.parse(input);
    if (actor.branchIds.length && !actor.branchIds.includes(data.branchId)) throw new AppError('forbidden');
    await postMoves(actor, 'opening', { type: 'opening', id: newId() }, data.lines.map((l) => ({ branchId: data.branchId, itemId: l.itemId, qty: l.qty })));
    await actor.audit('stock.opening', 'stock', data.branchId, undefined, { lines: data.lines.length });
  });
