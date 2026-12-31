import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { branches, customers, invoices, paymentAllocations, paymentCounters, paymentParts, payments, purchaseReceipts, suppliers } from '@/db/schema';
import { cancelJournal, postJournal, SYSTEM } from '@/modules/accounts';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';

export const PAYMENT_MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;
export const PARTY_TYPES = ['customer', 'supplier'] as const;

export const tender = z.array(z.object({ mode: z.enum(PAYMENT_MODES), amount: z.number().int().positive().max(1e15) })).max(5);
export type Tender = z.input<typeof tender>;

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
  /** How the amount was split across modes; needed only when there is more than one. */
  parts: tender.optional(),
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
/** Money paid to suppliers is shown only to people who may see suppliers. */
const mayPaySuppliers = ({ permissions }: Actor) => permissions.has('supplier.read');
const visible = (actor: Actor) => and(inMyBranches(actor), mayPaySuppliers(actor) ? undefined : eq(payments.partyType, 'customer'));

/** What submitted payments, other than `except`, have already applied to a bill. Drafts move no money. */
const appliedTo = (targetType: 'invoice' | 'receipt', targetId: SQL, except?: string) => sql<number>`coalesce((
  select sum(pa.amount)::bigint from payment_allocations pa join payments p on p.id = pa.payment_id
  where pa.target_id = ${targetId} and pa.target_type = ${targetType} and p.status = 'submitted'
  ${except ? sql`and p.id <> ${except}` : sql``}), 0)`;
const returnedOn = sql<number>`coalesce((select sum(r.total)::bigint from sales_returns r where r.invoice_id = "invoices"."id" and r.status = 'submitted'), 0)`;

/** Submitted bills or purchase receipts of one party that still have money due, oldest first. */
async function openBills({ tx }: Actor, partyType: (typeof PARTY_TYPES)[number], partyId: string, except?: string) {
  const rows = partyType === 'customer'
    ? await tx.select({
      id: invoices.id, number: invoices.number, submittedAt: invoices.submittedAt, total: invoices.total,
      allocated: appliedTo('invoice', sql`"invoices"."id"`, except), returned: returnedOn,
    }).from(invoices).where(and(eq(invoices.customerId, partyId), eq(invoices.status, 'submitted'))).orderBy(asc(invoices.submittedAt))
    : await tx.select({
      id: purchaseReceipts.id, number: purchaseReceipts.number, submittedAt: purchaseReceipts.submittedAt, total: purchaseReceipts.total,
      allocated: appliedTo('receipt', sql`"purchase_receipts"."id"`, except), returned: sql<number>`0`,
    }).from(purchaseReceipts).where(and(eq(purchaseReceipts.supplierId, partyId), eq(purchaseReceipts.status, 'submitted'))).orderBy(asc(purchaseReceipts.submittedAt));
  return rows.map((r) => ({
    id: r.id, number: r.number, submittedAt: r.submittedAt, total: Number(r.total), allocated: Number(r.allocated),
    outstanding: Number(r.total) - Number(r.allocated) - Number(r.returned),
  })).filter((r) => r.outstanding > 0);
}

export const openInvoices = (caller: Caller, customerId: string) =>
  act(caller, 'payment.create', (actor) => openBills(actor, 'customer', customerId));

export const openReceipts = (caller: Caller, supplierId: string) =>
  act(caller, 'payment.create', (actor) => {
    assertCan(actor, 'supplier.read');
    return openBills(actor, 'supplier', supplierId);
  });

/** What we owe each supplier: goods received less money paid. A negative balance is an advance. Matches the creditors ledger. */
export const payablesBySupplier = (caller: Caller) =>
  act(caller, 'payment.read', async (actor) => {
    assertCan(actor, 'supplier.read');
    const rows = await actor.tx.execute(sql`
      with billed as (
        select supplier_id, sum(total)::bigint as billed, max(submitted_at) as last_bill
        from purchase_receipts where status = 'submitted' group by supplier_id
      ),
      paid as (
        select party_id as supplier_id, sum(amount)::bigint as paid
        from payments where party_type = 'supplier' and status = 'submitted' group by party_id
      )
      select s.id as "supplierId", s.name as name, coalesce(b.billed, 0) as billed, coalesce(p.paid, 0) as paid,
        coalesce(b.billed, 0) - coalesce(p.paid, 0) as outstanding, b.last_bill as "lastBill"
      from suppliers s
      left join billed b on b.supplier_id = s.id
      left join paid p on p.supplier_id = s.id
      where coalesce(b.billed, 0) - coalesce(p.paid, 0) <> 0
      order by outstanding desc`);
    return rows as unknown as { supplierId: string; name: string; billed: number; paid: number; outstanding: number; lastBill: Date | null }[];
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
        select party_id as customer_id, sum(amount)::bigint as paid
        from payments where party_type = 'customer' and status = 'submitted' and party_id is not null group by party_id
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
      .where(visible(actor)).orderBy(desc(payments.createdAt)).limit(PAYMENTS_SHOWN));

export const getPayment = (caller: Caller, id: string) =>
  act(caller, 'payment.read', async (actor) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await actor.tx.select({
      payment: payments,
      customerName: customers.name, supplierName: suppliers.name,
    }).from(payments)
      .leftJoin(customers, and(eq(payments.partyType, sql`'customer'`), eq(customers.id, payments.partyId)))
      .leftJoin(suppliers, and(eq(payments.partyType, sql`'supplier'`), eq(suppliers.id, payments.partyId)))
      .where(and(eq(payments.id, id), visible(actor)));
    if (!row) return null;
    const allocations = await actor.tx.select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, id));
    const parts = await actor.tx.select({ mode: paymentParts.mode, amount: paymentParts.amount }).from(paymentParts)
      .where(eq(paymentParts.paymentId, id)).orderBy(asc(paymentParts.position));
    return {
      parts,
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

type PaymentData = Omit<z.output<typeof paymentInput>, 'partyId'> & { partyId: string | null };

/** Save a draft, or save-and-submit. Money comes in from a customer or goes out to a supplier.
 * Submit applies it oldest-first when no bills were picked. Runs inside the caller's transaction.
 * A null party is a walk-in paying at the counter; only billing does that. */
export async function writePayment(actor: Actor, data: PaymentData, submit: boolean) {
    const { tx, businessId, userId } = actor;
    assertCan(actor, 'payment.create');
    if (submit) assertCan(actor, 'payment.submit');
    if (actor.branchIds.length && !actor.branchIds.includes(data.branchId)) throw new AppError('forbidden');
    const incoming = data.partyType === 'customer';
    if (!incoming) assertCan(actor, 'supplier.read');
    const parts = data.parts ?? [];
    if (parts.length && parts.reduce((s, x) => s + x.amount, 0) !== data.amount) throw new AppError('invalid');
    const mode = parts[0]?.mode ?? data.mode;
    const table = incoming ? customers : suppliers;
    if (data.partyId) {
      // Lock the party so two payments submitted together cannot both settle the same bill.
      const [party] = await tx.select({ id: table.id }).from(table).where(eq(table.id, data.partyId)).for('update');
      if (!party) throw new AppError('invalid');
    } else if (!incoming) throw new AppError('invalid');

    const [currencyRow] = await tx.execute<{ currency: string }>(sql`select currency from businesses where id = ${businessId}`);
    const currency = (currencyRow as unknown as { currency: string }).currency;

    const [existing] = await tx.select().from(payments).where(eq(payments.id, data.id)).for('update');
    if (existing && existing.status !== 'draft') throw new AppError('alreadySubmitted');
    if (existing && existing.partyType !== data.partyType) throw new AppError('invalid');

    const targetType = incoming ? ('invoice' as const) : ('receipt' as const);
    const allocs = data.allocations.slice();
    if (allocs.some((a) => a.targetType !== targetType)) throw new AppError('invalid');
    if (data.partyId) {
      const open = await openBills(actor, data.partyType, data.partyId, data.id);
      // Resolve allocations: either client-supplied, or oldest bill first.
      if (!allocs.length && submit) {
        let left = data.amount;
        for (const bill of open) {
          if (left <= 0) break;
          const take = Math.min(left, bill.outstanding);
          allocs.push({ targetType, targetId: bill.id, amount: take });
          left -= take;
        }
      }
      const applied = new Map<string, number>();
      for (const a of allocs) applied.set(a.targetId, (applied.get(a.targetId) ?? 0) + a.amount);
      const due = new Map(open.map((b) => [b.id, b.outstanding]));
      for (const [id, amount] of applied) if (amount > (due.get(id) ?? 0)) throw new AppError('overApplied');
    }
    if (allocs.reduce((s, a) => s + a.amount, 0) > data.amount) throw new AppError('overAllocated');

    const number = submit ? (existing?.number ?? await nextNumber(actor)) : existing?.number ?? null;
    const row = {
      id: data.id, businessId, branchId: data.branchId,
      number, status: 'draft' as const,
      partyType: data.partyType, partyId: data.partyId, partyName: null,
      mode, reference: data.reference, receivedAt: data.receivedAt,
      amount: data.amount, currency, notes: data.notes,
      createdBy: userId, submittedAt: null, cancelledAt: null,
    };
    // Saved as a draft first: a trigger refuses allocation changes once the payment is submitted.
    if (existing) await tx.update(payments).set(row).where(eq(payments.id, data.id));
    else await tx.insert(payments).values(row);

    await tx.delete(paymentAllocations).where(eq(paymentAllocations.paymentId, data.id));
    if (allocs.length) {
      await tx.insert(paymentAllocations).values(allocs.map((a) => ({
        id: newId(), businessId, paymentId: data.id, targetType: a.targetType, targetId: a.targetId, amount: a.amount,
      })));
    }
    await tx.delete(paymentParts).where(eq(paymentParts.paymentId, data.id));
    if (parts.length > 1) {
      await tx.insert(paymentParts).values(parts.map((x, position) => ({ id: newId(), businessId, paymentId: data.id, position, ...x })));
    }
    // Money in: Dr Cash/Bank, Cr Debtors. Money out: Dr Creditors, Cr Cash/Bank.
    if (submit) {
      await tx.update(payments).set({ status: 'submitted', submittedAt: new Date() }).where(eq(payments.id, data.id));
      const money = (parts.length ? parts : [{ mode, amount: data.amount }]).map((x) => ({ accountCode: x.mode === 'cash' ? SYSTEM.CASH : SYSTEM.BANK, amount: x.amount }));
      const partyLine = data.partyId ? { partyType: data.partyType, partyId: data.partyId } : {};
      await postJournal(actor, {
        postingDate: data.receivedAt,
        narration: `Payment ${number ?? ''} (${parts.length > 1 ? parts.map((x) => x.mode).join(' + ') : mode})`.trim(),
        refType: 'payment', refId: data.id,
        lines: incoming
          ? [...money.map((m) => ({ accountCode: m.accountCode, debit: m.amount })), { accountCode: SYSTEM.DEBTORS, credit: data.amount, ...partyLine }]
          : [{ accountCode: SYSTEM.CREDITORS, debit: data.amount, ...partyLine }, ...money.map((m) => ({ accountCode: m.accountCode, credit: m.amount }))],
      });
    }
    await actor.audit(submit ? 'payment.submit' : 'payment.create', 'payment', data.id, undefined, { amount: data.amount, party: data.partyId });
    return { id: data.id, number };
}

export const savePayment = (caller: Caller, input: PaymentInput, submit: boolean) =>
  act(caller, 'payment.create', (actor) => writePayment(actor, paymentInput.parse(input), submit));

/** What has been paid against one bill, oldest first, with what is still due. */
export const billPayments = (caller: Caller, invoiceId: string) =>
  act(caller, 'payment.read', async ({ tx }) => {
    const rows = await tx.execute(sql`
      select p.id, p.number, p.received_at::text as date, p.mode, sum(a.amount)::bigint as amount,
        (select json_agg(json_build_object('mode', x.mode, 'amount', x.amount) order by x.position) from payment_parts x where x.payment_id = p.id) as parts
      from payments p join payment_allocations a on a.payment_id = p.id
      where a.target_type = 'invoice' and a.target_id = ${invoiceId} and p.status = 'submitted'
      group by p.id order by p.received_at, p.submitted_at`);
    const [bill] = await tx.execute<{ total: number; returned: number; customer_id: string | null }>(sql`
      select i.total, i.customer_id, coalesce((select sum(r.total) from sales_returns r where r.invoice_id = i.id and r.status = 'submitted'), 0)::bigint as returned
      from invoices i where i.id = ${invoiceId}`);
    if (!bill) return null;
    const payments = (rows as unknown as { id: string; number: string; date: string; mode: (typeof PAYMENT_MODES)[number]; amount: string; parts: { mode: (typeof PAYMENT_MODES)[number]; amount: number }[] | null }[])
      .map((r) => ({ ...r, amount: Number(r.amount) }));
    const total = Number(bill.total), returned = Number(bill.returned);
    const paid = payments.reduce((s, r) => s + r.amount, 0);
    return { total, returned, paid, due: Math.max(0, total - returned - paid), customerId: bill.customer_id, payments };
  });

/** A customer's running account: bills add to what they owe; returns and money received reduce it. */
export const customerAccount = (caller: Caller, customerId: string) =>
  act(caller, 'payment.read', async ({ tx }) => {
    const rows = await tx.execute(sql`
      select * from (
        select 'bill' as kind, id, number, submitted_at as at, round(total * exchange_rate)::bigint as amount
        from invoices where customer_id = ${customerId} and status = 'submitted'
        union all
        select 'return', id, number, created_at, total from sales_returns where customer_id = ${customerId} and status = 'submitted'
        union all
        select 'payment', id, number, submitted_at, amount from payments where party_type = 'customer' and party_id = ${customerId} and status = 'submitted'
      ) e order by at`);
    let balance = 0;
    const entries = (rows as unknown as { kind: 'bill' | 'return' | 'payment'; id: string; number: string; at: Date | string; amount: string }[]).map((r) => {
      const amount = Number(r.amount);
      balance += r.kind === 'bill' ? amount : -amount;
      return { ...r, at: new Date(r.at), amount, balance };
    });
    const sum = (kind: string) => entries.filter((e) => e.kind === kind).reduce((s, e) => s + e.amount, 0);
    return { entries, billed: sum('bill'), returned: sum('return'), paid: sum('payment'), balance };
  });

export const cancelPayment = (caller: Caller, id: string) =>
  act(caller, 'payment.cancel', async (actor) => {
    const [row] = await actor.tx.select().from(payments).where(and(eq(payments.id, id), visible(actor)));
    if (!row) throw new AppError('notFound');
    if (row.status !== 'submitted') throw new AppError('invalid');
    await actor.tx.update(payments).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(payments.id, id));
    await cancelJournal(actor, 'payment', id);
    await actor.audit('payment.cancel', 'payment', id);
  });

export const deletePayment = (caller: Caller, id: string) =>
  act(caller, 'payment.delete', async (actor) => {
    const { tx, audit } = actor;
    const [row] = await tx.select().from(payments).where(and(eq(payments.id, id), visible(actor)));
    if (!row) throw new AppError('notFound');
    if (row.status !== 'draft') throw new AppError('invalid');
    await tx.delete(payments).where(eq(payments.id, id));
    await audit('payment.delete', 'payment', id);
  });
