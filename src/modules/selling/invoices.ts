import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, businesses, customers, invoiceCounters, invoiceLines, invoices, items, salesDocLines, salesDocs, stockMoves } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { cancelJournal, postJournal, SYSTEM } from '@/modules/accounts';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';
import { postMoves } from '@/modules/stock/moves';
import { billTotals } from './totals';

const discount = { discountType: z.enum(['percent', 'amount']), discountValue: z.number().int().min(0).max(1e10) };
const invoiceInput = z.object({
  /** Made by the screen, so sending the same bill twice cannot create two. */
  id: z.uuid(),
  branchId: z.uuid(),
  customerId: z.uuid().nullable(),
  ...discount,
  lines: z.array(z.object({
    itemId: z.uuid(), qty: z.number().positive().max(100_000).refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6), ...discount,
  })).min(1).max(200),
  /** What the person saw. A different result means a price or tax changed meanwhile. */
  expectedTotal: z.number().int(),
  /** Optional: currency code (defaults to business.currency) and FX rate to base. */
  currency: z.string().length(3).optional(),
  exchangeRate: z.number().positive().max(1e6).optional(),
  /** The submitted quotation or sales order this bill is made from; only read when the bill is created. */
  sourceId: z.uuid().optional(),
});
export type InvoiceInput = z.input<typeof invoiceInput>;

/** Rates agreed on the source quotation or order; empty for an ordinary bill. */
async function quotedPrices({ tx }: Actor, sourceId: string | null) {
  if (!sourceId) return new Map<string, { price: number; taxRate: number }>();
  const rows = await tx.select({ itemId: salesDocLines.itemId, price: salesDocLines.price, taxRate: salesDocLines.taxRate }).from(salesDocLines)
    .innerJoin(salesDocs, eq(salesDocs.id, salesDocLines.docId)).where(and(eq(salesDocs.id, sourceId), eq(salesDocs.status, 'submitted')));
  return new Map(rows.map((r) => [r.itemId, r]));
}

const INVOICES_SHOWN = 500;
const inMyBranches = ({ branchIds }: Actor) => (branchIds.length ? inArray(invoices.branchId, branchIds) : undefined);

export const listInvoices = (caller: Caller) =>
  act(caller, 'invoice.read', (actor) =>
    actor.tx.select({
      id: invoices.id, number: invoices.number, status: invoices.status, customer: sql<string | null>`coalesce(${invoices.customerName}, ${customers.name})`,
      branch: branches.name, currency: invoices.currency, total: invoices.total, createdAt: invoices.createdAt, submittedAt: invoices.submittedAt,
    }).from(invoices).innerJoin(branches, eq(branches.id, invoices.branchId)).leftJoin(customers, eq(customers.id, invoices.customerId))
      .where(inMyBranches(actor)).orderBy(desc(invoices.createdAt)).limit(INVOICES_SHOWN));

/** A draft follows today's item prices; an issued bill shows what was charged. */
export const getInvoice = (caller: Caller, id: string) =>
  act(caller, 'invoice.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ invoice: invoices, customer: customers.name, customerEmail: customers.email }).from(invoices)
      .leftJoin(customers, eq(customers.id, invoices.customerId)).where(and(eq(invoices.id, id), inMyBranches(actor)));
    if (!row) return null;
    const { invoice } = row;
    const rows = await actor.tx.select({ line: invoiceLines, item: items }).from(invoiceLines).innerJoin(items, eq(items.id, invoiceLines.itemId))
      .where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.position));
    return {
      invoice,
      customer: invoice.customerId ? { id: invoice.customerId, name: invoice.customerName ?? row.customer ?? '', email: row.customerEmail ?? null } : null,
      lines: rows.map(({ line, item }) => {
        const from = invoice.status === 'draft' && !invoice.sourceId ? item : line;
        return {
          item: { id: item.id, name: from.name, sku: from.sku, unit: from.unit, price: from.price, taxRate: from.taxRate },
          qty: line.qty, discountType: line.discountType, discountValue: line.discountValue,
        };
      }),
    };
  });

/** Full invoice payload for printing — includes customer GSTIN/address and item HSN. */
export const getInvoiceForPrint = (caller: Caller, id: string) =>
  act(caller, 'invoice.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({ invoice: invoices, customer: customers, branch: branches }).from(invoices)
      .innerJoin(branches, eq(branches.id, invoices.branchId))
      .leftJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(eq(invoices.id, id), inMyBranches(actor)));
    if (!row) return null;
    const lineRows = await actor.tx.select({ line: invoiceLines, item: items }).from(invoiceLines)
      .innerJoin(items, eq(items.id, invoiceLines.itemId))
      .where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.position));
    return {
      invoice: row.invoice, customer: row.customer, branch: row.branch,
      lines: lineRows.map(({ line, item }) => ({ line, hsn: item.hsnCode })),
    };
  });

export const billingBranches = (caller: Caller) =>
  act(caller, 'invoice.read', ({ tx, branchIds }) =>
    tx.select({ id: branches.id, name: branches.name }).from(branches)
      .where(and(isNull(branches.archivedAt), branchIds.length ? inArray(branches.id, branchIds) : undefined)).orderBy(branches.type, branches.name));

export const searchCustomers = (caller: Caller, text: string) =>
  act(caller, 'customer.read', async ({ tx }) => {
    const q = z.string().trim().max(120).parse(text);
    const base = tx.select({ id: customers.id, name: customers.name, phone: customers.phone }).from(customers);
    if (!q) return base.where(eq(customers.disabled, false)).orderBy(customers.name).limit(8);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    return base.where(and(eq(customers.disabled, false), or(ilike(customers.name, like), ilike(customers.phone, like)))).orderBy(customers.name).limit(8);
  });

async function lockDraft(actor: Actor, id: string) {
  const [invoice] = await actor.tx.select().from(invoices).where(and(eq(invoices.id, id), inMyBranches(actor))).for('update');
  if (!invoice) throw new AppError('notFound');
  if (invoice.status !== 'draft') throw new AppError('notDraft');
  return invoice;
}

/** Saves a draft, and issues it when `submit` is set. Prices and tax always come from the item, never from the caller. */
export const saveInvoice = (caller: Caller, input: InvoiceInput, submit: boolean) =>
  act(caller, null, async (actor) => {
    const { tx, businessId, audit } = actor;
    const { id, lines, expectedTotal, sourceId, ...bill } = invoiceInput.parse(input);

    const [branch] = await tx.select().from(branches).where(and(eq(branches.id, bill.branchId), isNull(branches.archivedAt)));
    if (!branch) throw new AppError('invalid');
    if (actor.branchIds.length && !actor.branchIds.includes(branch.id)) throw new AppError('forbidden');

    const [business] = await tx.select({ currency: businesses.currency, allowMultiCurrency: businesses.allowMultiCurrency }).from(businesses).where(eq(businesses.id, businessId));
    const baseCurrency = business!.currency;
    // Multi-currency: allowed only when business opts in. Rate must be 1 for same-currency bills.
    const chosenCurrency = (business!.allowMultiCurrency && bill.currency) || baseCurrency;
    const chosenRate = chosenCurrency === baseCurrency ? 1 : (bill.exchangeRate ?? 1);
    if (chosenCurrency !== baseCurrency && chosenRate <= 0) throw new AppError('invalid');
    const created = await tx.insert(invoices)
      .values({ id, businessId, branchId: branch.id, currency: chosenCurrency, exchangeRate: chosenRate, createdBy: caller.userId, sourceId })
      .onConflictDoNothing({ target: invoices.id }).returning({ id: invoices.id });
    assertCan(actor, created.length ? 'invoice.create' : 'invoice.write');
    if (submit) assertCan(actor, 'invoice.submit');
    const draft = await lockDraft(actor, id);
    const quoted = await quotedPrices(actor, draft.sourceId);

    let customerName: string | null = null;
    if (bill.customerId) {
      const [customer] = await tx.select().from(customers).where(eq(customers.id, bill.customerId));
      if (!customer || customer.disabled) throw new AppError('unavailable');
      customerName = customer.name;
    }
    const found = await tx.select().from(items).where(and(eq(items.disabled, false), inArray(items.id, lines.map((l) => l.itemId))));
    const full = lines.map((l) => {
      const item = found.find((i) => i.id === l.itemId);
      if (!item) throw new AppError('unavailable');
      return { ...l, item, price: quoted.get(item.id)?.price ?? item.price, taxRate: quoted.get(item.id)?.taxRate ?? item.taxRate };
    });

    const totals = billTotals(full, bill);
    if (totals.tooMuch) throw new AppError('discount');
    if (totals.tooLarge) throw new AppError('invalid');
    if (totals.total !== expectedTotal) throw new AppError('priceChanged');

    // Approval gate: over-threshold bills from non-approvers stay as draft, awaiting_approval=true.
    const [bizRow] = await tx.select({ threshold: businesses.approvalThreshold }).from(businesses).where(eq(businesses.id, businessId));
    const threshold = Number(bizRow?.threshold ?? 0);
    const needsApproval = submit && threshold > 0 && totals.total >= threshold && !actor.permissions.has('invoice.approve');
    if (needsApproval) submit = false; // force back to draft for the approver to submit

    await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
    await tx.insert(invoiceLines).values(full.map(({ item, ...l }, i) => ({
      id: newId(), businessId, invoiceId: id, position: i, itemId: item.id, name: item.name, sku: item.sku, unit: item.unit,
      price: l.price, taxRate: l.taxRate, qty: l.qty, discountType: l.discountType, discountValue: l.discountValue, ...totals.lines[i]!,
    })));

    let issued = {};
    if (submit) {
      // Stock check: for items that maintain stock and don't allow negatives,
      // the branch's on-hand must cover the sale. Combine duplicate lines first.
      const need = new Map<string, number>();
      for (const l of full) {
        if (!l.item.isStockItem || l.item.allowNegativeStock) continue;
        need.set(l.item.id, (need.get(l.item.id) ?? 0) + l.qty);
      }
      if (need.size) {
        // Lock these item rows for the rest of the transaction so a concurrent sale
        // can't read the same on-hand and let both bills pass the check below.
        await tx.select({ id: items.id }).from(items).where(inArray(items.id, [...need.keys()])).for('update');
        const onHand = await tx.select({ itemId: stockMoves.itemId, qty: sql<string>`coalesce(sum(${stockMoves.qty}), 0)` }).from(stockMoves)
          .where(and(eq(stockMoves.branchId, branch.id), inArray(stockMoves.itemId, [...need.keys()])))
          .groupBy(stockMoves.itemId);
        const have = new Map(onHand.map((r) => [r.itemId, Number(r.qty)]));
        const short = [...need].flatMap(([itemId, qty]) => {
          const available = have.get(itemId) ?? 0;
          if (available >= qty) return [];
          const item = full.find((l) => l.item.id === itemId)!.item;
          return [`${item.name} (short ${(qty - available).toFixed(3).replace(/\.?0+$/, '')} ${item.unit})`];
        });
        if (short.length) throw new AppError('insufficientStock', short.join(', '));
      }

      // The counter row stays locked until this bill is saved, so numbers have no gaps or repeats.
      const [counter] = await tx.insert(invoiceCounters).values({ businessId, last: 1 })
        .onConflictDoUpdate({ target: invoiceCounters.businessId, set: { last: sql`${invoiceCounters.last} + 1` } }).returning();
      issued = { status: 'submitted' as const, number: `INV-${String(counter!.last).padStart(5, '0')}`, customerName, submittedAt: new Date() };

      // Post stock moves for items that maintain stock (negative qty = outbound sale).
      const moves = full.filter((l) => l.item.isStockItem).map((l) => ({ branchId: branch.id, itemId: l.item.id, qty: -l.qty }));
      await postMoves(actor, 'sale', { type: 'invoice', id }, moves);

      // Post accounting entry in BASE currency so reports don't need a per-row conversion.
      const toBase = (v: number) => Math.round(v * chosenRate);
      await postJournal(actor, {
        postingDate: new Date().toISOString().slice(0, 10),
        narration: `Sale ${(issued as { number?: string }).number ?? ''}${chosenCurrency !== baseCurrency ? ` @ ${chosenRate} ${chosenCurrency}/${baseCurrency}` : ''}`.trim(),
        refType: 'invoice', refId: id,
        lines: [
          { accountCode: bill.customerId ? SYSTEM.DEBTORS : SYSTEM.CASH, debit: toBase(totals.total), partyType: bill.customerId ? 'customer' : undefined, partyId: bill.customerId ?? undefined },
          ...(totals.tax > 0 ? [{ accountCode: SYSTEM.OUTPUT_TAX, credit: toBase(totals.tax) }] : []),
          { accountCode: SYSTEM.SALES, credit: toBase(totals.total - totals.tax) },
        ],
      });
    }
    const { subtotal, lineDiscount, billDiscount, tax, total } = totals;
    // Save the chosen currency + rate (ignore the request if multi-currency isn't allowed).
    await tx.update(invoices).set({ ...bill, currency: chosenCurrency, exchangeRate: chosenRate, subtotal, lineDiscount, billDiscount, tax, total, awaitingApproval: needsApproval, ...issued }).where(eq(invoices.id, id));
    if (created.length) await audit('invoice.create', 'invoice', id, undefined, { total });
    else if (!submit) await audit('invoice.update', 'invoice', id, undefined, { total });
    if (submit) await audit('invoice.submit', 'invoice', id, undefined, { total, ...issued, customerName: undefined });
    if (needsApproval) await audit('invoice.awaiting_approval', 'invoice', id, undefined, { total });
    return id;
  });

/** List drafts that hit the approval threshold and need an approver's submit. */
export const listPendingApprovals = (caller: Caller) =>
  act(caller, 'invoice.approve', (actor) =>
    actor.tx.select({
      id: invoices.id, branchId: invoices.branchId, branch: branches.name,
      customer: sql<string | null>`coalesce(${invoices.customerName}, ${customers.name})`,
      currency: invoices.currency, total: invoices.total,
      createdBy: invoices.createdBy, createdAt: invoices.createdAt,
    }).from(invoices)
      .innerJoin(branches, eq(branches.id, invoices.branchId))
      .leftJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(eq(invoices.status, 'draft'), eq(invoices.awaitingApproval, true), inMyBranches(actor)))
      .orderBy(desc(invoices.createdAt)));

/** Approver submits a pending-approval draft. Reuses the normal submit path. */
export const approveInvoice = (caller: Caller, id: string) =>
  act(caller, 'invoice.approve', async (actor) => {
    const [invoice] = await actor.tx.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.status, 'draft'), eq(invoices.awaitingApproval, true)));
    if (!invoice) throw new AppError('notFound');
    await actor.tx.update(invoices).set({ awaitingApproval: false, approvedBy: caller.userId, approvedAt: new Date() }).where(eq(invoices.id, id));
    await actor.audit('invoice.approve', 'invoice', id, undefined, { total: invoice.total });
  });

/** Reject: returns to plain draft so the creator can edit or delete. */
export const rejectInvoice = (caller: Caller, id: string) =>
  act(caller, 'invoice.approve', async (actor) => {
    const [invoice] = await actor.tx.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.status, 'draft'), eq(invoices.awaitingApproval, true)));
    if (!invoice) throw new AppError('notFound');
    await actor.tx.update(invoices).set({ awaitingApproval: false }).where(eq(invoices.id, id));
    await actor.audit('invoice.reject', 'invoice', id);
  });

export const cancelInvoice = (caller: Caller, id: string) =>
  act(caller, 'invoice.cancel', async (actor) => {
    const rows = await actor.tx.update(invoices).set({ status: 'cancelled', cancelledAt: new Date() })
      .where(and(eq(invoices.id, id), eq(invoices.status, 'submitted'), inMyBranches(actor))).returning({ id: invoices.id, branchId: invoices.branchId });
    if (!rows.length) throw new AppError('notFound');
    const invoice = rows[0]!;
    // Reverse the stock moves that the submit posted, for items that maintain stock.
    const lineRows = await actor.tx.select({ itemId: invoiceLines.itemId, qty: invoiceLines.qty, isStockItem: items.isStockItem })
      .from(invoiceLines).innerJoin(items, eq(items.id, invoiceLines.itemId)).where(eq(invoiceLines.invoiceId, id));
    const reversals = lineRows.filter((l) => l.isStockItem).map((l) => ({ branchId: invoice.branchId, itemId: l.itemId, qty: Number(l.qty) }));
    await postMoves(actor, 'sale_cancel', { type: 'invoice', id }, reversals);
    await cancelJournal(actor, 'invoice', id);
    await actor.audit('invoice.cancel', 'invoice', id);
  });

export const deleteDraft = (caller: Caller, id: string) =>
  act(caller, 'invoice.delete', async (actor) => {
    await lockDraft(actor, id);
    await actor.tx.delete(invoices).where(eq(invoices.id, id));
    await actor.audit('invoice.delete', 'invoice', id);
  });
