import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, items, stockMoves } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from '@/modules/platform';

export type Reason = 'sale' | 'sale_cancel' | 'sale_return' | 'sale_return_cancel' | 'receive' | 'receive_cancel' | 'adjust' | 'opening' | 'transfer_out' | 'transfer_in';
export type MoveLine = { branchId: string; itemId: string; qty: number };

/**
 * Append-only: never update or delete. Called by services inside the caller's transaction
 * (billing posts here, for example), so permissions are the calling service's job.
 */
export async function postMoves(actor: Actor, reason: Reason, ref: { type: string; id: string }, lines: MoveLine[]) {
  if (!lines.length) return;
  await actor.tx.insert(stockMoves).values(lines.map((l) => ({
    id: newId(), businessId: actor.businessId, branchId: l.branchId, itemId: l.itemId, qty: l.qty, reason,
    refType: ref.type, refId: ref.id, createdBy: actor.userId,
  })));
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

const openingInput = z.object({ branchId: z.uuid(), lines: z.array(z.object({ itemId: z.uuid(), qty: z.number().positive().max(100_000) })).min(1).max(500) });
export type OpeningInput = z.input<typeof openingInput>;

export const postOpeningStock = (caller: Caller, input: OpeningInput) =>
  act(caller, 'stock.adjust', async (actor) => {
    const data = openingInput.parse(input);
    if (actor.branchIds.length && !actor.branchIds.includes(data.branchId)) throw new AppError('forbidden');
    await postMoves(actor, 'opening', { type: 'opening', id: newId() }, data.lines.map((l) => ({ branchId: data.branchId, itemId: l.itemId, qty: l.qty })));
    await actor.audit('stock.opening', 'stock', data.branchId, undefined, { lines: data.lines.length });
  });
