import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, businesses, customers, invoices, items, leads, salesDocCounters, salesDocLines, salesDocs } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, decideApproval, myRoleId, passApprovals, pendingRules, type Actor, type ApprovalDoc, type Caller } from '@/modules/platform';
import { saveInvoice } from '@/modules/selling/invoices';
import { billTotals } from '@/modules/selling/totals';
import { customerForLead } from './leads';

/** Quotation and sales order: same shape, different permission and number series. Neither moves stock or money. */
export type DocKind = 'quotation' | 'order';
export const DOC = {
  quotation: { type: 'quotation', prefix: 'QTN', path: '/app/quotations' },
  order: { type: 'sales_order', prefix: 'SO', path: '/app/sales-orders' },
} as const;

const discount = { discountType: z.enum(['percent', 'amount']), discountValue: z.number().int().min(0).max(1e10) };
const docInput = z.object({
  id: z.uuid(), kind: z.enum(['quotation', 'order']), branchId: z.uuid(),
  leadId: z.uuid().nullable(), customerId: z.uuid().nullable(),
  validTill: z.union([z.literal(''), z.iso.date()]).optional().transform((v) => v || null),
  ...discount,
  lines: z.array(z.object({
    itemId: z.uuid(), qty: z.number().positive().max(100_000).refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6), ...discount,
  })).min(1).max(200),
  expectedTotal: z.number().int(),
});
export type DocInput = z.input<typeof docInput>;

const mine = ({ branchIds }: Actor) => (branchIds.length ? inArray(salesDocs.branchId, branchIds) : undefined);

export const listDocs = (caller: Caller, kind: DocKind) =>
  act(caller, `${DOC[kind].type}.read`, (actor) =>
    actor.tx.select().from(salesDocs).where(and(eq(salesDocs.kind, kind), mine(actor))).orderBy(desc(salesDocs.createdAt)).limit(500));

export const getDoc = (caller: Caller, kind: DocKind, id: string) =>
  act(caller, `${DOC[kind].type}.read`, async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [doc] = await actor.tx.select().from(salesDocs).where(and(eq(salesDocs.id, id), eq(salesDocs.kind, kind), mine(actor)));
    if (!doc) return null;
    const lines = await actor.tx.select().from(salesDocLines).where(eq(salesDocLines.docId, id)).orderBy(asc(salesDocLines.position));
    return { doc, lines };
  });

async function insertDoc(actor: Actor, values: Omit<typeof salesDocs.$inferInsert, 'businessId' | 'createdBy'>) {
  return actor.tx.insert(salesDocs).values({ ...values, businessId: actor.businessId, createdBy: actor.userId })
    .onConflictDoNothing({ target: salesDocs.id }).returning({ id: salesDocs.id });
}

async function nextNumber(actor: Actor, kind: DocKind) {
  const [counter] = await actor.tx.insert(salesDocCounters).values({ businessId: actor.businessId, kind, last: 1 })
    .onConflictDoUpdate({ target: [salesDocCounters.businessId, salesDocCounters.kind], set: { last: sql`${salesDocCounters.last} + 1` } }).returning();
  return `${DOC[kind].prefix}-${String(counter!.last).padStart(5, '0')}`;
}

export const saveDoc = (caller: Caller, input: DocInput, submit: boolean) =>
  act(caller, null, async (actor) => {
    const { tx } = actor;
    const { id, kind, lines, expectedTotal, ...head } = docInput.parse(input);
    const type = DOC[kind].type;
    const [branch] = await tx.select().from(branches).where(and(eq(branches.id, head.branchId), isNull(branches.archivedAt)));
    if (!branch) throw new AppError('invalid');
    if (actor.branchIds.length && !actor.branchIds.includes(branch.id)) throw new AppError('forbidden');

    // Who it is for. An order needs a customer, so a lead is converted here.
    let { leadId, customerId } = head;
    let partyName: string;
    if (leadId && kind === 'order' && !customerId) customerId = await customerForLead(actor, leadId);
    if (customerId) {
      const [c] = await tx.select().from(customers).where(eq(customers.id, customerId));
      if (!c || c.disabled) throw new AppError('unavailable');
      partyName = c.name;
    } else {
      const [l] = leadId ? await tx.select().from(leads).where(eq(leads.id, leadId)) : [];
      if (!l) throw new AppError('invalid', 'party');
      partyName = l.company || l.name;
      customerId = l.customerId;
    }

    const [business] = await tx.select({ currency: businesses.currency }).from(businesses).where(eq(businesses.id, actor.businessId));
    const created = await insertDoc(actor, { id, kind, branchId: branch.id, leadId, customerId, partyName, currency: business!.currency });
    assertCan(actor, `${type}.${created.length ? 'create' : 'write'}`);
    if (submit) assertCan(actor, `${type}.submit`);
    const [doc] = await tx.select().from(salesDocs).where(and(eq(salesDocs.id, id), eq(salesDocs.kind, kind), mine(actor))).for('update');
    if (!doc) throw new AppError('notFound');
    if (doc.status !== 'draft') throw new AppError('notDraft');

    // An order made from a quotation keeps the quoted rates.
    const quoted = new Map(doc.sourceId
      ? (await tx.select().from(salesDocLines).where(eq(salesDocLines.docId, doc.sourceId))).map((l) => [l.itemId, l])
      : []);
    const found = await tx.select().from(items).where(and(eq(items.disabled, false), inArray(items.id, lines.map((l) => l.itemId))));
    const full = lines.map((l) => {
      const item = found.find((i) => i.id === l.itemId);
      if (!item) throw new AppError('unavailable');
      return { ...l, item, price: quoted.get(item.id)?.price ?? item.price, taxRate: quoted.get(item.id)?.taxRate ?? item.taxRate };
    });
    const totals = billTotals(full, head);
    if (totals.tooMuch) throw new AppError('discount');
    if (totals.tooLarge) throw new AppError('invalid');
    if (totals.total !== expectedTotal) throw new AppError('priceChanged');

    await tx.delete(salesDocLines).where(eq(salesDocLines.docId, id));
    await tx.insert(salesDocLines).values(full.map(({ item, ...l }, i) => ({
      id: newId(), businessId: actor.businessId, docId: id, position: i, itemId: item.id, name: item.name, sku: item.sku, unit: item.unit,
      price: l.price, taxRate: l.taxRate, qty: l.qty, discountType: l.discountType, discountValue: l.discountValue, ...totals.lines[i]!,
    })));
    const { subtotal, lineDiscount, billDiscount, tax, total } = totals;
    const fingerprint = JSON.stringify([customerId ?? leadId, total, head.discountType, head.discountValue,
      full.map((l) => [l.item.id, l.qty, l.price, l.discountType, l.discountValue])]);
    const waiting = submit && !(await passApprovals(actor, type, id, total, fingerprint));
    if (waiting) submit = false;
    const issued = submit ? { status: 'submitted' as const, number: await nextNumber(actor, kind), submittedAt: new Date() } : {};
    await tx.update(salesDocs).set({
      branchId: branch.id, customerId, partyName, validTill: head.validTill, discountType: head.discountType, discountValue: head.discountValue,
      subtotal, lineDiscount, billDiscount, tax, total, awaitingApproval: waiting, approvalFingerprint: fingerprint, ...issued,
    }).where(eq(salesDocs.id, id));
    await actor.audit(`${type}.${submit ? 'submit' : created.length ? 'create' : 'update'}`, type, id, undefined, { total });
    return id;
  });

/** A draft sales order copied from a submitted quotation. */
export const orderFromQuotation = (caller: Caller, quotationId: string) =>
  act(caller, 'sales_order.create', async (actor) => {
    const [q] = await actor.tx.select().from(salesDocs).where(and(eq(salesDocs.id, quotationId), eq(salesDocs.kind, 'quotation'), eq(salesDocs.status, 'submitted'), mine(actor)));
    if (!q) throw new AppError('notFound');
    const customerId = q.customerId ?? await customerForLead(actor, q.leadId!);
    const [customer] = await actor.tx.select().from(customers).where(eq(customers.id, customerId));
    const id = newId();
    await insertDoc(actor, {
      id, kind: 'order', branchId: q.branchId, leadId: q.leadId, customerId, partyName: customer!.name, sourceId: q.id, currency: q.currency,
      discountType: q.discountType, discountValue: q.discountValue, subtotal: q.subtotal, lineDiscount: q.lineDiscount, billDiscount: q.billDiscount, tax: q.tax, total: q.total,
    });
    const lines = await actor.tx.select().from(salesDocLines).where(eq(salesDocLines.docId, q.id));
    await actor.tx.insert(salesDocLines).values(lines.map((l) => ({ ...l, id: newId(), docId: id })));
    await actor.audit('sales_order.create', 'sales_order', id, undefined, { from: q.number });
    return id;
  });

export const cancelDoc = (caller: Caller, kind: DocKind, id: string) =>
  act(caller, `${DOC[kind].type}.cancel`, async (actor) => {
    const rows = await actor.tx.update(salesDocs).set({ status: 'cancelled' })
      .where(and(eq(salesDocs.id, id), eq(salesDocs.kind, kind), eq(salesDocs.status, 'submitted'), mine(actor))).returning({ id: salesDocs.id });
    if (!rows.length) throw new AppError('notFound');
    await actor.audit(`${DOC[kind].type}.cancel`, DOC[kind].type, id);
  });

export const deleteDocDraft = (caller: Caller, kind: DocKind, id: string) =>
  act(caller, `${DOC[kind].type}.delete`, async (actor) => {
    const [doc] = await actor.tx.select().from(salesDocs).where(and(eq(salesDocs.id, id), eq(salesDocs.kind, kind), mine(actor))).for('update');
    if (!doc) throw new AppError('notFound');
    if (doc.status !== 'draft') throw new AppError('notDraft');
    await actor.tx.delete(salesDocs).where(eq(salesDocs.id, id));
    await actor.audit(`${DOC[kind].type}.delete`, DOC[kind].type, id);
  });

/** A draft bill for a submitted quotation or order, at the quoted rates. */
export async function invoiceFromDoc(caller: Caller, kind: DocKind, docId: string) {
  const { input } = await act(caller, 'invoice.create', async (actor) => {
    const [doc] = await actor.tx.select().from(salesDocs).where(and(eq(salesDocs.id, docId), eq(salesDocs.kind, kind), eq(salesDocs.status, 'submitted'), mine(actor)));
    if (!doc) throw new AppError('notFound');
    const customerId = doc.customerId ?? await customerForLead(actor, doc.leadId!);
    const lines = await actor.tx.select().from(salesDocLines).where(eq(salesDocLines.docId, doc.id)).orderBy(asc(salesDocLines.position));
    return {
      input: {
        id: newId(), branchId: doc.branchId, customerId, sourceId: doc.id, discountType: doc.discountType, discountValue: doc.discountValue,
        lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, discountType: l.discountType, discountValue: l.discountValue })), expectedTotal: doc.total,
      },
    };
  });
  return saveInvoice(caller, input, false);
}

export const isDocAwaiting = (caller: Caller, kind: DocKind, id: string) =>
  act(caller, `${DOC[kind].type}.read`, async ({ tx }) => (await tx.select({ w: salesDocs.awaitingApproval }).from(salesDocs).where(eq(salesDocs.id, id)))[0]?.w ?? false);

/** Approve or reject a waiting quotation or order; submitted after the last step when the approver may submit it. */
export async function decideDoc(caller: Caller, kind: DocKind, id: string, approve: boolean) {
  const type = DOC[kind].type;
  const found = await act(caller, `${type}.read`, async (actor) => {
    const [doc] = await actor.tx.select().from(salesDocs)
      .where(and(eq(salesDocs.id, id), eq(salesDocs.kind, kind), eq(salesDocs.status, 'draft'), eq(salesDocs.awaitingApproval, true), mine(actor))).for('update');
    if (!doc) throw new AppError('notFound');
    const { more } = await decideApproval(actor, type, { id, total: doc.total, fingerprint: doc.approvalFingerprint ?? '', createdBy: doc.createdBy }, approve);
    if (!more) await actor.tx.update(salesDocs).set({ awaitingApproval: false }).where(eq(salesDocs.id, id));
    const lines = await actor.tx.select().from(salesDocLines).where(eq(salesDocLines.docId, id)).orderBy(asc(salesDocLines.position));
    return { doc, lines, submit: approve && !more && actor.permissions.has(`${type}.submit`) && actor.permissions.has(`${type}.write`) };
  });
  if (!found.submit) return;
  const { doc, lines } = found;
  await saveDoc(caller, {
    id, kind, branchId: doc.branchId, leadId: doc.leadId, customerId: doc.customerId, validTill: doc.validTill ?? '',
    discountType: doc.discountType, discountValue: doc.discountValue, expectedTotal: doc.total,
    lines: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), discountType: l.discountType, discountValue: l.discountValue })),
  }, true);
}

/** Waiting documents of every type that this person is the current approver for. */
export const approvalQueue = (caller: Caller) =>
  act(caller, null, async (actor) => {
    const mineRole = await myRoleId(actor);
    const waiting: { docType: ApprovalDoc; id: string; party: string | null; total: number; fingerprint: string | null; createdAt: Date }[] = [];
    if (actor.permissions.has('invoice.read')) {
      waiting.push(...(await actor.tx.select({ id: invoices.id, party: invoices.customerName, total: invoices.total, fingerprint: invoices.approvalFingerprint, createdAt: invoices.createdAt, name: customers.name })
        .from(invoices).leftJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(eq(invoices.status, 'draft'), eq(invoices.awaitingApproval, true), actor.branchIds.length ? inArray(invoices.branchId, actor.branchIds) : undefined)))
        .map((r) => ({ ...r, party: r.party ?? r.name, docType: 'invoice' as const })));
    }
    const docs = await actor.tx.select().from(salesDocs).where(and(eq(salesDocs.status, 'draft'), eq(salesDocs.awaitingApproval, true), mine(actor)));
    for (const d of docs) {
      const docType = DOC[d.kind].type;
      if (actor.permissions.has(`${docType}.read`)) waiting.push({ docType, id: d.id, party: d.partyName, total: d.total, fingerprint: d.approvalFingerprint, createdAt: d.createdAt });
    }
    const out = [];
    for (const w of waiting) {
      const [next] = await pendingRules(actor, w.docType, w.id, w.total, w.fingerprint ?? '');
      if (actor.isOwner || (next && next.roleId === mineRole)) out.push({ ...w, step: next?.step ?? 0 });
    }
    return out.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
  });
