import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { customers, leads, salesDocs } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, type Actor, type Caller } from '@/modules/platform';

export const LEAD_SOURCES = ['walk_in', 'phone', 'whatsapp', 'referral', 'website', 'other'] as const;
/** `converted` is set only by converting, so it is not offered as a choice. */
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'lost'] as const;

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
export const leadInput = z.object({
  name: z.string().trim().min(1).max(120), company: optional(120), phone: optional(30), address: optional(300), notes: optional(1000),
  email: z.union([z.literal(''), z.email().max(200)]).optional().transform((v) => v || null),
  source: z.enum(LEAD_SOURCES).default('walk_in'), status: z.enum(LEAD_STATUSES).default('new'),
});
export type LeadInput = z.input<typeof leadInput>;

export const listLeads = (caller: Caller) =>
  act(caller, 'lead.read', ({ tx }) => tx.select().from(leads).orderBy(desc(leads.createdAt)).limit(1000));

export const getLead = (caller: Caller, id: string) =>
  act(caller, 'lead.read', async ({ tx }) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await tx.select().from(leads).where(eq(leads.id, id));
    return row ?? null;
  });

export const saveLead = (caller: Caller, input: LeadInput, id?: string) =>
  act(caller, id ? 'lead.write' : 'lead.create', async ({ tx, audit, businessId }) => {
    const data = leadInput.parse(input);
    if (!id) {
      const made = newId();
      await tx.insert(leads).values({ ...data, id: made, businessId, createdBy: caller.userId });
      await audit('lead.create', 'lead', made);
      return made;
    }
    const [row] = await tx.select().from(leads).where(eq(leads.id, id)).for('update');
    if (!row) throw new AppError('notFound');
    // A converted lead stays converted whatever the form says.
    await tx.update(leads).set({ ...data, status: row.customerId ? 'converted' : data.status }).where(eq(leads.id, id));
    await audit('lead.update', 'lead', id);
    return id;
  });

export const deleteLead = (caller: Caller, id: string) =>
  act(caller, 'lead.delete', async ({ tx, audit }) => {
    try {
      const rows = await tx.delete(leads).where(eq(leads.id, id)).returning({ id: leads.id });
      if (!rows.length) throw new AppError('notFound');
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError('inUse');
    }
    await audit('lead.delete', 'lead', id);
  });

/** The lead's customer, made on first use. Runs inside the caller's transaction. */
export async function customerForLead(actor: Actor, leadId: string) {
  const [lead] = await actor.tx.select().from(leads).where(eq(leads.id, leadId)).for('update');
  if (!lead) throw new AppError('notFound');
  if (lead.customerId) return lead.customerId;
  assertCan(actor, 'customer.create');
  const id = newId();
  await actor.tx.insert(customers).values({
    id, businessId: actor.businessId, name: lead.company || lead.name, type: lead.company ? 'company' : 'individual',
    phone: lead.phone, email: lead.email, address: lead.address,
  });
  await actor.tx.update(leads).set({ customerId: id, status: 'converted' }).where(eq(leads.id, leadId));
  // Quotations raised while this was still a lead now belong to the customer too.
  await actor.tx.update(salesDocs).set({ customerId: id }).where(eq(salesDocs.leadId, leadId));
  await actor.audit('lead.convert', 'lead', leadId, undefined, { customerId: id });
  return id;
}

export const convertLead = (caller: Caller, id: string) => act(caller, 'lead.write', (actor) => customerForLead(actor, id));
