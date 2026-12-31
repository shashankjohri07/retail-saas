import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { branches, customers, invoices, paymentAllocations, paymentCounters, payments, suppliers } from '@/db/schema';
import { cancelJournal, postJournal, SYSTEM } from '@/modules/accounts';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';

export const PAYMENT_MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;
export const PARTY_TYPES = ['customer', 'supplier'] as const;

export const paymentInput = z.object({
  id: z.uuid(),
  branchId: z.uuid(),
  partyType: z.enum(PARTY_TYPES),
  partyId: z.uuid(),
  mode: z.enum(PAYMENT_MODES),
  reference: z.string().trim().max(60).nullish().transform((v) => v || null),
  receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().int().positive().max(1e15),
  notes: z.string().trim().max(500).nullish().transform((v) => v || null),
  /** Server allocates FIFO if empty; UI may override per-invoice. */
  allocations: z.array(z.object({
    targetType: z.enum(['invoice', 'receipt']),
    targetId: z.uuid(),
    amount: z.number().int().positive(),
  })).max(100),
});
export type PaymentInput = z.input<typeof paymentInput>;

const PAYMENTS_SHOWN = 500;
const inMyBranches = ({ branchIds }: Actor) => (branchIds.length ? inArray(payments.branchId, branchIds) : undefined);

/** Open invoices (submitted and not fully allocated) for a customer, oldest first. */
export const openInvoices = (caller: Caller, customerId: string) =>
  act(caller, 'payment.create', async ({ tx }) => {
    const rows = await tx.select({
      id: invoices.id, number: invoices.number, submittedAt: invoices.submittedAt, total: invoices.total,
      allocated: sql<number>`coalesce(sum(case when ${paymentAllocations.targetType} = 'invoice' and ${payments.status} <> 'cancelled' then ${paymentAllocations.amount} else 0 end), 0)::bigint`,
    }).from(invoices)
      .leftJoin(paymentAllocations, and(eq(paymentAllocations.targetType, sql`'invoice'`), eq(paymentAllocations.targetId, invoices.id)))
      .leftJoin(payments, eq(payments.id, paymentAllocations.paymentId))
      .where(and(eq(invoices.customerId, customerId), eq(invoices.status, 'submitted')))
      .groupBy(invoices.id).orderBy(asc(invoices.submittedAt));
    return rows.map((r) => ({ ...r, outstanding: Number(r.total) - Number(r.allocated) })).filter((r) => r.outstanding > 0);
  });

/** Running outstanding per customer: sum(submitted invoices) - sum(non-cancelled payment allocations). */
export const outstandingByCustomer = (caller: Caller) =>
  act(caller, 'payment.read', async ({ tx }) =>
    tx.execute<{ customerId: string; name: string; billed: number; paid: number; outstanding: number; lastBill: Date | null }>(sql`
      with billed as (
        select customer_id as customer_id, sum(total * exchange_rate)::bigint as billed, max(submitted_at) as last_bill
        from invoices where status = 'submitted' and customer_id is not null group by customer_id
      ),
      returned as (
        select customer_id, sum(total)::bigint as returned
        from sales_returns where status = 'submitted' and customer_id is not null group by customer_id
      ),
      paid as (
        select p.party_id as customer_id, sum(a.amount)::bigint as paid
        from payments p join payment_allocations a on a.payment_id = p.id
        where p.party_type = 'customer' and p.status <> 'cancelled' and a.target_type = 'invoice'
        group by p.party_id
      )
      select c.id as "customerId", c.name as name,
        coalesce(b.billed, 0) - coalesce(r.returned, 0) as billed,
        coalesce(p.paid, 0) as paid,
        coalesce(b.billed, 0) - coalesce(r.returned, 0) - coalesce(p.paid, 0) as outstanding,
        b.last_bill as "lastBill"
      from customers c
      left join billed b on b.customer_id = c.id
      left join returned r on r.customer_id = c.id
      left join paid p on p.customer_id = c.id
      where coalesce(b.billed, 0) - coalesce(r.returned, 0) - coalesce(p.paid, 0) > 0
      order by outstanding desc
    `).then((rows) => rows as unknown as { customerId: string; name: string; billed: number; paid: number; outstanding: number; lastBill: Date | null }[]));

export const listPayments = (caller: Caller) =>
  act(caller, 'payment.read', (actor) =>
    actor.tx.select({
      id: payments.id, number: payments.number, status: payments.status,
      partyType: payments.partyType, party: sql<string | null>`coalesce(${payments.partyName}, ${customers.name}, ${suppliers.name})`,
      mode: payments.mode, amount: payments.amount, currency: payments.currency,
      branch: branches.name, receivedAt: payments.receivedAt, createdAt: payments.createdAt,
    }).from(payments)
      .innerJoin(branches, eq(branches.id, payments.branchId))
      .leftJoin(customers, and(eq(payments.partyType, sql`'customer'`), eq(customers.id, payments.partyId)))
      .leftJoin(suppliers, and(eq(payments.partyType, sql`'supplier'`), eq(suppliers.id, payments.partyId)))
      .where(inMyBranches(actor)).orderBy(desc(payments.createdAt)).limit(PAYMENTS_SHOWN));

export const getPayment = (caller: Caller, id: string) =>
  act(caller, 'payment.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({
      payment: payments,
      customerName: customers.name, supplierName: suppliers.name,
    }).from(payments)
      .leftJoin(customers, and(eq(payments.partyType, sql`'customer'`), eq(customers.id, payments.partyId)))
      .leftJoin(suppliers, and(eq(payments.partyType, sql`'supplier'`), eq(suppliers.id, payments.partyId)))
      .where(and(eq(payments.id, id), inMyBranches(actor)));
    if (!row) return null;
    const allocations = await actor.tx.select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, id));
    return {
      payment: row.payment,
      party: { id: row.payment.partyId, name: row.payment.partyName ?? row.customerName ?? row.supplierName ?? '' },
      allocations,
    };
  });

/** Next invoice-style number for payments: PAY-0001, PAY-0002, ... */
async function nextNumber({ tx, businessId }: Actor): Promise<string> {
  const [row] = await tx.insert(paymentCounters).values({ businessId, last: 1 })
    .onConflictDoUpdate({ target: paymentCounters.businessId, set: { last: sql`${paymentCounters.last} + 1` } })
    .returning({ last: paymentCounters.last });
  return `PAY-${String(row!.last).padStart(4, '0')}`;
}

/** Save a draft, or save-and-submit. Submit allocates FIFO if no explicit allocations given. */
export const savePayment = (caller: Caller, input: PaymentInput, submit: boolean) =>
  act(caller, 'payment.create', async (actor) => {
    const data = paymentInput.parse(input);
    if (data.partyType !== 'customer') throw new AppError('invalid'); // supplier payments land in P0b (Returns phase)
    const { tx, businessId } = actor;
    const [currencyRow] = await tx.execute<{ currency: string }>(sql`select currency from businesses where id = ${businessId}`);
    const currency = (currencyRow as unknown as { currency: string }).currency;

    const [existing] = await tx.select().from(payments).where(eq(payments.id, data.id));
    if (existing && existing.status !== 'draft') throw new AppError('alreadySubmitted');

    // Resolve allocations: either client-supplied, or FIFO against open invoices.
    let allocs = data.allocations.slice();
    if (!allocs.length && submit) {
      const open = await openInvoices(caller, data.partyId);
      let left = data.amount;
      for (const inv of open) {
        if (left <= 0) break;
        const take = Math.min(left, inv.outstanding);
        allocs.push({ targetType: 'invoice', targetId: inv.id, amount: take });
        left -= take;
      }
    }
    const allocated = allocs.reduce((s, a) => s + a.amount, 0);
    if (allocated > data.amount) throw new AppError('overAllocated');

    // Per-invoice cap: cannot allocate more than invoice.total - already-paid.
    if (allocs.length) {
      const invIds = allocs.filter((a) => a.targetType === 'invoice').map((a) => a.targetId);
      if (invIds.length) {
        const caps = await tx.select({
          id: invoices.id, total: invoices.total,
          paid: sql<number>`coalesce((select sum(pa.amount)::bigint from payment_allocations pa join payments p on p.id = pa.payment_id where pa.target_id = "invoices"."id" and pa.target_type = 'invoice' and p.status <> 'cancelled' and p.id <> ${data.id}), 0)`,
        }).from(invoices).where(inArray(invoices.id, invIds));
        const capById = new Map(caps.map((c) => [c.id, Number(c.total) - Number(c.paid)]));
        for (const a of allocs) {
          if (a.targetType !== 'invoice') continue;
          if (a.amount > (capById.get(a.targetId) ?? 0)) throw new AppError('overApplied');
        }
      }
    }

    const number = submit ? (existing?.number ?? await nextNumber(actor)) : existing?.number ?? null;
    const row = {
      id: data.id, businessId, branchId: data.branchId,
      number, status: submit ? ('submitted' as const) : ('draft' as const),
      partyType: data.partyType, partyId: data.partyId, partyName: null,
      mode: data.mode, reference: data.reference, receivedAt: data.receivedAt,
      amount: data.amount, currency, notes: data.notes,
      createdBy: caller.userId, submittedAt: submit ? new Date() : null, cancelledAt: null,
    };
    // Saved as a draft first: a trigger refuses allocation changes once the payment is submitted.
    const draft = { ...row, status: 'draft' as const, submittedAt: null };
    if (existing) await tx.update(payments).set(draft).where(eq(payments.id, data.id));
    else await tx.insert(payments).values(draft);

    // Rebuild allocations (draft only; submitted protected by trigger).
    await tx.delete(paymentAllocations).where(eq(paymentAllocations.paymentId, data.id));
    if (allocs.length) {
      await tx.insert(paymentAllocations).values(allocs.map((a) => ({
        id: newId(), businessId, paymentId: data.id, targetType: a.targetType, targetId: a.targetId, amount: a.amount,
      })));
    }
    // Dr Cash/Bank, Cr Debtors on submit. Only customer payments post today.
    if (submit) {
      await tx.update(payments).set({ status: row.status, submittedAt: row.submittedAt }).where(eq(payments.id, data.id));
      const cashSide = data.mode === 'cash' ? SYSTEM.CASH : SYSTEM.BANK;
      await postJournal(actor, {
        postingDate: data.receivedAt,
        narration: `Payment ${number ?? ''} (${data.mode})`.trim(),
        refType: 'payment', refId: data.id,
        lines: [
          { accountCode: cashSide, debit: data.amount },
          { accountCode: SYSTEM.DEBTORS, credit: data.amount, partyType: 'customer', partyId: data.partyId },
        ],
      });
    }
    await actor.audit(submit ? 'payment.submit' : 'payment.create', 'payment', data.id, undefined, { amount: data.amount, party: data.partyId });
    return { id: data.id, number };
  });

export const cancelPayment = (caller: Caller, id: string) =>
  act(caller, 'payment.cancel', async (actor) => {
    const [row] = await actor.tx.select().from(payments).where(eq(payments.id, id));
    if (!row) throw new AppError('notFound');
    if (row.status !== 'submitted') throw new AppError('invalid');
    await actor.tx.update(payments).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(payments.id, id));
    await cancelJournal(actor, 'payment', id);
    await actor.audit('payment.cancel', 'payment', id);
  });

export const deletePayment = (caller: Caller, id: string) =>
  act(caller, 'payment.delete', async ({ tx, audit }) => {
    const [row] = await tx.select().from(payments).where(eq(payments.id, id));
    if (!row) throw new AppError('notFound');
    if (row.status !== 'draft') throw new AppError('invalid');
    await tx.delete(payments).where(eq(payments.id, id));
    await audit('payment.delete', 'payment', id);
  });
