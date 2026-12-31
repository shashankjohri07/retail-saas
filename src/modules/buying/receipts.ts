import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, businesses, items, purchaseReceiptCounters, purchaseReceiptLines, purchaseReceipts, suppliers } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { cancelJournal, postJournal, SYSTEM } from '@/modules/accounts';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';
import { postMoves } from '@/modules/stock/moves';

const receiptInput = z.object({
  id: z.uuid(),
  branchId: z.uuid(),
  supplierId: z.uuid(),
  lines: z.array(z.object({
    itemId: z.uuid(),
    qty: z.number().positive().max(100_000).refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6),
    rate: z.number().int().min(0).max(1e12),
    taxRate: z.number().int().min(0).max(10_000),
  })).min(1).max(200),
  expectedTotal: z.number().int(),
});
export type ReceiptInput = z.input<typeof receiptInput>;

const RECEIPTS_SHOWN = 500;
const inMyBranches = ({ branchIds }: Actor) => (branchIds.length ? inArray(purchaseReceipts.branchId, branchIds) : undefined);

export const listReceipts = (caller: Caller) =>
  act(caller, 'receipt.read', (actor) =>
    actor.tx.select({
      id: purchaseReceipts.id, number: purchaseReceipts.number, status: purchaseReceipts.status,
      supplier: sql<string | null>`coalesce(${purchaseReceipts.supplierName}, ${suppliers.name})`,
      branch: branches.name, currency: purchaseReceipts.currency, total: purchaseReceipts.total,
      createdAt: purchaseReceipts.createdAt, submittedAt: purchaseReceipts.submittedAt,
    }).from(purchaseReceipts)
      .innerJoin(branches, eq(branches.id, purchaseReceipts.branchId))
      .leftJoin(suppliers, eq(suppliers.id, purchaseReceipts.supplierId))
      .where(inMyBranches(actor)).orderBy(desc(purchaseReceipts.createdAt)).limit(RECEIPTS_SHOWN));

export const getReceipt = (caller: Caller, id: string) =>
  act(caller, 'receipt.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ receipt: purchaseReceipts, supplier: suppliers.name }).from(purchaseReceipts)
      .leftJoin(suppliers, eq(suppliers.id, purchaseReceipts.supplierId)).where(and(eq(purchaseReceipts.id, id), inMyBranches(actor)));
    if (!row) return null;
    const { receipt } = row;
    const lineRows = await actor.tx.select({ line: purchaseReceiptLines, item: items }).from(purchaseReceiptLines)
      .innerJoin(items, eq(items.id, purchaseReceiptLines.itemId))
      .where(eq(purchaseReceiptLines.receiptId, id)).orderBy(asc(purchaseReceiptLines.position));
    return {
      receipt,
      supplier: { id: receipt.supplierId, name: receipt.supplierName ?? row.supplier ?? '' },
      lines: lineRows.map(({ line, item }) => ({
        item: { id: item.id, name: line.name, sku: line.sku, unit: line.unit, price: line.rate, taxRate: line.taxRate },
        qty: Number(line.qty),
      })),
    };
  });

export const receivingBranches = (caller: Caller) =>
  act(caller, 'receipt.read', ({ tx, branchIds }) =>
    tx.select({ id: branches.id, name: branches.name }).from(branches)
      .where(and(isNull(branches.archivedAt), branchIds.length ? inArray(branches.id, branchIds) : undefined)).orderBy(branches.type, branches.name));

async function lockDraft(actor: Actor, id: string) {
  const [receipt] = await actor.tx.select().from(purchaseReceipts).where(and(eq(purchaseReceipts.id, id), inMyBranches(actor))).for('update');
  if (!receipt) throw new AppError('notFound');
  if (receipt.status !== 'draft') throw new AppError('notDraft');
  return receipt;
}

/** Saves a draft, and issues it when `submit` is set. On submit, posts stock moves (receive, +qty). */
export const saveReceipt = (caller: Caller, input: ReceiptInput, submit: boolean) =>
  act(caller, null, async (actor) => {
    const { tx, businessId, audit } = actor;
    const { id, lines, expectedTotal, ...head } = receiptInput.parse(input);

    const [branch] = await tx.select().from(branches).where(and(eq(branches.id, head.branchId), isNull(branches.archivedAt)));
    if (!branch) throw new AppError('invalid');
    if (actor.branchIds.length && !actor.branchIds.includes(branch.id)) throw new AppError('forbidden');

    const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, head.supplierId));
    if (!supplier || supplier.disabled) throw new AppError('unavailable');

    const [business] = await tx.select({ currency: businesses.currency }).from(businesses).where(eq(businesses.id, businessId));
    const created = await tx.insert(purchaseReceipts)
      .values({ id, businessId, branchId: branch.id, supplierId: supplier.id, currency: business!.currency, createdBy: caller.userId })
      .onConflictDoNothing({ target: purchaseReceipts.id }).returning({ id: purchaseReceipts.id });
    assertCan(actor, created.length ? 'receipt.create' : 'receipt.write');
    if (submit) assertCan(actor, 'receipt.submit');
    await lockDraft(actor, id);

    const found = await tx.select().from(items).where(and(eq(items.disabled, false), inArray(items.id, lines.map((l) => l.itemId))));
    const full = lines.map((l) => {
      const item = found.find((i) => i.id === l.itemId);
      if (!item) throw new AppError('unavailable');
      const gross = Math.round(l.rate * l.qty);
      const tax = Math.round((gross * l.taxRate) / 10_000);
      return { ...l, item, gross, tax, total: gross + tax };
    });

    const subtotal = full.reduce((s, l) => s + l.gross, 0);
    const taxTotal = full.reduce((s, l) => s + l.tax, 0);
    const grandTotal = subtotal + taxTotal;
    if (grandTotal !== expectedTotal) throw new AppError('priceChanged');

    await tx.delete(purchaseReceiptLines).where(eq(purchaseReceiptLines.receiptId, id));
    await tx.insert(purchaseReceiptLines).values(full.map((l, i) => ({
      id: newId(), businessId, receiptId: id, position: i,
      itemId: l.item.id, name: l.item.name, sku: l.item.sku, unit: l.item.unit,
      rate: l.rate, taxRate: l.taxRate, qty: l.qty, gross: l.gross, tax: l.tax, total: l.total,
    })));

    let issued = {};
    if (submit) {
      const [counter] = await tx.insert(purchaseReceiptCounters).values({ businessId, last: 1 })
        .onConflictDoUpdate({ target: purchaseReceiptCounters.businessId, set: { last: sql`${purchaseReceiptCounters.last} + 1` } }).returning();
      issued = { status: 'submitted' as const, number: `GRN-${String(counter!.last).padStart(5, '0')}`, supplierName: supplier.name, submittedAt: new Date() };

      // Post stock moves for items that maintain stock (positive qty = goods received).
      const moves = full.filter((l) => l.item.isStockItem).map((l) => ({ branchId: branch.id, itemId: l.item.id, qty: l.qty, costPerUnit: l.rate }));
      await postMoves(actor, 'receive', { type: 'receipt', id }, moves);

      // Dr Purchases + Dr GST Input, Cr Creditors.
      await postJournal(actor, {
        postingDate: new Date().toISOString().slice(0, 10),
        narration: `Purchase ${(issued as { number?: string }).number ?? ''}`.trim(),
        refType: 'receipt', refId: id,
        lines: [
          { accountCode: SYSTEM.PURCHASES, debit: subtotal },
          ...(taxTotal > 0 ? [{ accountCode: SYSTEM.INPUT_TAX, debit: taxTotal }] : []),
          { accountCode: SYSTEM.CREDITORS, credit: grandTotal, partyType: 'supplier', partyId: supplier.id },
        ],
      });
    }
    await tx.update(purchaseReceipts).set({ branchId: branch.id, supplierId: supplier.id, subtotal, tax: taxTotal, total: grandTotal, ...issued }).where(eq(purchaseReceipts.id, id));
    if (created.length) await audit('receipt.create', 'receipt', id, undefined, { total: grandTotal });
    else if (!submit) await audit('receipt.update', 'receipt', id);
    if (submit) await audit('receipt.submit', 'receipt', id, undefined, { total: grandTotal, ...issued });
    return id;
  });

export const cancelReceipt = (caller: Caller, id: string) =>
  act(caller, 'receipt.cancel', async (actor) => {
    const rows = await actor.tx.update(purchaseReceipts).set({ status: 'cancelled', cancelledAt: new Date() })
      .where(and(eq(purchaseReceipts.id, id), eq(purchaseReceipts.status, 'submitted'), inMyBranches(actor)))
      .returning({ id: purchaseReceipts.id, branchId: purchaseReceipts.branchId });
    if (!rows.length) throw new AppError('notFound');
    const receipt = rows[0]!;
    const lineRows = await actor.tx.select({ itemId: purchaseReceiptLines.itemId, qty: purchaseReceiptLines.qty, isStockItem: items.isStockItem })
      .from(purchaseReceiptLines).innerJoin(items, eq(items.id, purchaseReceiptLines.itemId))
      .where(eq(purchaseReceiptLines.receiptId, id));
    const reversals = lineRows.filter((l) => l.isStockItem).map((l) => ({ branchId: receipt.branchId, itemId: l.itemId, qty: -Number(l.qty) }));
    await postMoves(actor, 'receive_cancel', { type: 'receipt', id }, reversals);
    await cancelJournal(actor, 'receipt', id);
    await actor.audit('receipt.cancel', 'receipt', id);
  });

export const deleteReceiptDraft = (caller: Caller, id: string) =>
  act(caller, 'receipt.delete', async (actor) => {
    await lockDraft(actor, id);
    await actor.tx.delete(purchaseReceipts).where(eq(purchaseReceipts.id, id));
    await actor.audit('receipt.delete', 'receipt', id);
  });

/** A receipt with the supplier's details and each item's HSN code. */
export const getReceiptForPrint = (caller: Caller, id: string) =>
  act(caller, 'receipt.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ receipt: purchaseReceipts, supplier: suppliers, branch: branches.name }).from(purchaseReceipts)
      .innerJoin(branches, eq(branches.id, purchaseReceipts.branchId))
      .leftJoin(suppliers, eq(suppliers.id, purchaseReceipts.supplierId))
      .where(and(eq(purchaseReceipts.id, id), inMyBranches(actor)));
    if (!row) return null;
    const lines = await actor.tx.select({ line: purchaseReceiptLines, hsn: items.hsnCode }).from(purchaseReceiptLines)
      .innerJoin(items, eq(items.id, purchaseReceiptLines.itemId)).where(eq(purchaseReceiptLines.receiptId, id)).orderBy(asc(purchaseReceiptLines.position));
    return { ...row, lines };
  });
