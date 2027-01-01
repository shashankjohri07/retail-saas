import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, customers, invoiceLines, invoices, items, returnCounters, salesReturnLines, salesReturns, stockMoves } from '@/db/schema';
import { businessDay, cancelJournal, postJournal, SYSTEM } from '@/modules/accounts';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';
import { postMoves } from '@/modules/stock/moves';

const returnInput = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  reason: z.string().trim().max(500).nullish().transform((v) => v || null),
  lines: z.array(z.object({
    invoiceLineId: z.uuid(),
    qty: z.number().positive().max(100_000).refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6),
  })).min(1).max(200),
});
export type ReturnInput = z.input<typeof returnInput>;

const RETURNS_SHOWN = 500;
const inMyBranches = ({ branchIds }: Actor) => (branchIds.length ? inArray(salesReturns.branchId, branchIds) : undefined);

export const listReturns = (caller: Caller) =>
  act(caller, 'invoice.return', (actor) =>
    actor.tx.select({
      id: salesReturns.id, number: salesReturns.number, status: salesReturns.status,
      invoiceId: salesReturns.invoiceId, invoiceNumber: invoices.number,
      customer: sql<string | null>`coalesce(${salesReturns.customerName}, ${customers.name})`,
      branch: branches.name, currency: salesReturns.currency, total: salesReturns.total,
      createdAt: salesReturns.createdAt,
    }).from(salesReturns)
      .innerJoin(branches, eq(branches.id, salesReturns.branchId))
      .innerJoin(invoices, eq(invoices.id, salesReturns.invoiceId))
      .leftJoin(customers, eq(customers.id, salesReturns.customerId))
      .where(inMyBranches(actor)).orderBy(desc(salesReturns.createdAt)).limit(RETURNS_SHOWN));

export const getReturn = (caller: Caller, id: string) =>
  act(caller, 'invoice.return', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ ret: salesReturns, invoice: invoices, customerName: customers.name }).from(salesReturns)
      .innerJoin(invoices, eq(invoices.id, salesReturns.invoiceId))
      .leftJoin(customers, eq(customers.id, salesReturns.customerId))
      .where(and(eq(salesReturns.id, id), inMyBranches(actor)));
    if (!row) return null;
    const lines = await actor.tx.select().from(salesReturnLines).where(eq(salesReturnLines.returnId, id)).orderBy(asc(salesReturnLines.position));
    return {
      ret: row.ret, invoice: { id: row.invoice.id, number: row.invoice.number },
      customer: row.ret.customerId ? { id: row.ret.customerId, name: row.ret.customerName ?? row.customerName ?? '' } : null,
      lines,
    };
  });

export const listReturnsForInvoice = (caller: Caller, invoiceId: string) =>
  act(caller, 'invoice.read', (actor) =>
    actor.tx.select({ id: salesReturns.id, number: salesReturns.number, status: salesReturns.status, total: salesReturns.total, createdAt: salesReturns.createdAt })
      .from(salesReturns).where(eq(salesReturns.invoiceId, invoiceId)).orderBy(desc(salesReturns.createdAt)));

/** Pre-fill a return form from an invoice: remaining returnable qty per original line. */
export const prepareReturn = (caller: Caller, invoiceId: string) =>
  act(caller, 'invoice.return', async ({ tx, branchIds }) => {
    const [invoice] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), branchIds.length ? inArray(invoices.branchId, branchIds) : undefined));
    if (!invoice || invoice.status !== 'submitted') throw new AppError('invalid');

    const linesWithItem = await tx.select({ line: invoiceLines, item: items }).from(invoiceLines)
      .innerJoin(items, eq(items.id, invoiceLines.itemId))
      .where(eq(invoiceLines.invoiceId, invoiceId)).orderBy(asc(invoiceLines.position));

    const alreadyReturned = await tx.select({
      invoiceLineId: salesReturnLines.invoiceLineId,
      qty: sql<string>`sum(${salesReturnLines.qty})`,
    }).from(salesReturnLines)
      .innerJoin(salesReturns, eq(salesReturns.id, salesReturnLines.returnId))
      .where(and(eq(salesReturns.invoiceId, invoiceId), eq(salesReturns.status, 'submitted')))
      .groupBy(salesReturnLines.invoiceLineId);
    const returned = new Map(alreadyReturned.map((r) => [r.invoiceLineId, Number(r.qty)]));

    return {
      invoice: { id: invoice.id, number: invoice.number, branchId: invoice.branchId, customerId: invoice.customerId, currency: invoice.currency, total: invoice.total },
      lines: linesWithItem.map(({ line, item }) => ({
        invoiceLineId: line.id, itemId: item.id,
        name: line.name, sku: line.sku, unit: line.unit,
        price: line.price, taxRate: line.taxRate,
        originalQty: Number(line.qty),
        returnedQty: returned.get(line.id) ?? 0,
        maxReturnable: Math.max(0, Number(line.qty) - (returned.get(line.id) ?? 0)),
        lineTotal: line.total,
        isStockItem: item.isStockItem,
      })),
    };
  });

/** Submit a return in one shot (no draft lifecycle for returns — keep it simple). */
export const saveReturn = (caller: Caller, input: ReturnInput) =>
  act(caller, 'invoice.return', async (actor) => {
    const { tx, businessId, audit } = actor;
    const data = returnInput.parse(input);

    const [invoice] = await tx.select().from(invoices).where(and(eq(invoices.id, data.invoiceId), inArray(invoices.status, ['submitted']))).for('update');
    if (!invoice) throw new AppError('invalid');
    if (actor.branchIds.length && !actor.branchIds.includes(invoice.branchId)) throw new AppError('forbidden');

    const lineIds = data.lines.map((l) => l.invoiceLineId);
    const origLines = await tx.select({ line: invoiceLines, item: items }).from(invoiceLines)
      .innerJoin(items, eq(items.id, invoiceLines.itemId))
      .where(and(eq(invoiceLines.invoiceId, data.invoiceId), inArray(invoiceLines.id, lineIds)));
    const byId = new Map(origLines.map((r) => [r.line.id, r]));

    // Per-line cap: cannot return more than was originally sold minus already returned.
    const already = await tx.select({ invoiceLineId: salesReturnLines.invoiceLineId, qty: sql<string>`sum(${salesReturnLines.qty})` })
      .from(salesReturnLines).innerJoin(salesReturns, eq(salesReturns.id, salesReturnLines.returnId))
      .where(and(eq(salesReturns.invoiceId, data.invoiceId), eq(salesReturns.status, 'submitted')))
      .groupBy(salesReturnLines.invoiceLineId);
    const returned = new Map(already.map((r) => [r.invoiceLineId, Number(r.qty)]));

    let subtotal = 0, tax = 0, total = 0;
    const outLines = data.lines.map((l, i) => {
      const o = byId.get(l.invoiceLineId);
      if (!o) throw new AppError('invalid');
      const cap = Number(o.line.qty) - (returned.get(l.invoiceLineId) ?? 0);
      if (l.qty > cap + 1e-9) throw new AppError('overApplied');
      // Prorate the line's net+tax by qty to match what the customer was actually charged.
      const ratio = l.qty / Number(o.line.qty);
      const lineTotal = Math.round(o.line.total * ratio);
      const lineTax = Math.round(o.line.tax * ratio);
      const lineGross = Math.round(o.line.gross * ratio);
      subtotal += lineGross; tax += lineTax; total += lineTotal;
      return { line: o.line, item: o.item, qty: l.qty, gross: lineGross, taxAmt: lineTax, total: lineTotal, position: i };
    });

    // Assign RET-00001 counter.
    const [counter] = await tx.insert(returnCounters).values({ businessId, last: 1 })
      .onConflictDoUpdate({ target: returnCounters.businessId, set: { last: sql`${returnCounters.last} + 1` } }).returning();
    const number = `RET-${String(counter!.last).padStart(5, '0')}`;

    await tx.insert(salesReturns).values({
      id: data.id, businessId, branchId: invoice.branchId, number, status: 'submitted',
      invoiceId: data.invoiceId, customerId: invoice.customerId, customerName: invoice.customerName,
      currency: invoice.currency, subtotal, tax, total, reason: data.reason, createdBy: caller.userId,
    });
    await tx.insert(salesReturnLines).values(outLines.map((o) => ({
      id: newId(), businessId, returnId: data.id, position: o.position,
      invoiceLineId: o.line.id, itemId: o.item.id,
      name: o.line.name, sku: o.line.sku, unit: o.line.unit,
      price: o.line.price, taxRate: o.line.taxRate, qty: o.qty,
      gross: o.gross, tax: o.taxAmt, total: o.total,
    })));

    // Positive stock moves: goods come back onto the branch's shelf.
    // They come back at what they cost when they left.
    const sold = await tx.select({ itemId: stockMoves.itemId, cost: stockMoves.costPerUnit }).from(stockMoves)
      .where(and(eq(stockMoves.refType, 'invoice'), eq(stockMoves.refId, data.invoiceId), eq(stockMoves.reason, 'sale')));
    const costOf = new Map(sold.map((m) => [m.itemId, m.cost ?? 0]));
    const moves = outLines.filter((o) => o.item.isStockItem).map((o) => ({ branchId: invoice.branchId, itemId: o.item.id, qty: o.qty, costPerUnit: costOf.get(o.item.id) }));
    if (moves.length) await postMoves(actor, 'sale_return', { type: 'invoice', id: data.id }, moves);

    // Dr Sales Returns (reduces income), Dr output tax reverse, Cr Debtors (reduces what customer owes).
    await postJournal(actor, {
      postingDate: await businessDay(actor),
      narration: `Return ${number}`,
      refType: 'return', refId: data.id,
      lines: [
        { accountCode: SYSTEM.SALES_RETURNS, debit: total - tax }, // net of discounts, like the sale itself
        ...(tax > 0 ? [{ accountCode: SYSTEM.OUTPUT_TAX, debit: tax }] : []),
        { accountCode: SYSTEM.DEBTORS, credit: total, partyType: invoice.customerId ? 'customer' : undefined, partyId: invoice.customerId ?? undefined },
      ],
    });

    await audit('invoice.return', 'invoice', data.id, undefined, { invoice: data.invoiceId, total, number });
    return { id: data.id, number };
  });

export const cancelReturn = (caller: Caller, id: string) =>
  act(caller, 'invoice.return', async (actor) => {
    const [row] = await actor.tx.select().from(salesReturns).where(eq(salesReturns.id, id));
    if (!row) throw new AppError('notFound');
    if (row.status !== 'submitted') throw new AppError('invalid');
    const lineRows = await actor.tx.select({ itemId: salesReturnLines.itemId, qty: salesReturnLines.qty, isStockItem: items.isStockItem })
      .from(salesReturnLines).innerJoin(items, eq(items.id, salesReturnLines.itemId)).where(eq(salesReturnLines.returnId, id));
    await actor.tx.update(salesReturns).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(salesReturns.id, id));
    // Reversal: goods leave the shelf again.
    const reversals = lineRows.filter((l) => l.isStockItem).map((l) => ({ branchId: row.branchId, itemId: l.itemId, qty: -Number(l.qty) }));
    if (reversals.length) await postMoves(actor, 'sale_return_cancel', { type: 'invoice', id }, reversals);
    await cancelJournal(actor, 'return', id);
    await actor.audit('invoice.return_cancel', 'invoice', id, undefined, { invoice: row.invoiceId });
  });

/** A credit note with the customer's details and each item's HSN code. */
export const getReturnForPrint = (caller: Caller, id: string) =>
  act(caller, 'invoice.return', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ ret: salesReturns, bill: invoices.number, customer: customers, branch: branches.name }).from(salesReturns)
      .innerJoin(invoices, eq(invoices.id, salesReturns.invoiceId))
      .innerJoin(branches, eq(branches.id, salesReturns.branchId))
      .leftJoin(customers, eq(customers.id, salesReturns.customerId))
      .where(and(eq(salesReturns.id, id), inMyBranches(actor)));
    if (!row) return null;
    const lines = await actor.tx.select({ line: salesReturnLines, hsn: items.hsnCode }).from(salesReturnLines)
      .innerJoin(items, eq(items.id, salesReturnLines.itemId)).where(eq(salesReturnLines.returnId, id)).orderBy(asc(salesReturnLines.position));
    return { ...row, lines };
  });
