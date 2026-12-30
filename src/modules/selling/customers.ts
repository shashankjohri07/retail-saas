import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { customers } from '@/db/schema';
import { AppError, isForeignKeyViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller, type UploadTarget } from '@/modules/platform';

const optional = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const customerInput = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(['individual', 'company']),
  phone: optional(30),
  email: z.union([z.literal('').transform(() => null), z.string().trim().toLowerCase().pipe(z.email())]).nullish(),
  taxId: optional(40),
  address: optional(300),
  notes: optional(1000),
});
export type CustomerInput = z.input<typeof customerInput>;

export const listCustomers = (caller: Caller) =>
  act(caller, 'customer.read', ({ tx }) => tx.select().from(customers).orderBy(customers.name));

/** Lightweight catalog for client-side pickers — id, name, phone, taxId.
 *  Capped at 5000 to stay cheap; above that the picker falls back to remote search. */
export const customerCatalog = (caller: Caller) =>
  act(caller, 'customer.read', ({ tx }) =>
    tx.select({ id: customers.id, name: customers.name, phone: customers.phone, taxId: customers.taxId })
      .from(customers).where(eq(customers.disabled, false)).orderBy(customers.name).limit(5000));

export const getCustomer = (caller: Caller, id: string) =>
  act(caller, 'customer.read', async ({ tx }) =>
    (z.uuid().safeParse(id).success ? (await tx.select().from(customers).where(eq(customers.id, id)))[0] : undefined) ?? null);

export const saveCustomer = (caller: Caller, input: CustomerInput, id?: string) =>
  act(caller, id ? 'customer.write' : 'customer.create', async ({ tx, audit }) => {
    const data = customerInput.parse(input);
    if (!id) {
      const created = newId();
      await tx.insert(customers).values({ id: created, businessId: caller.businessId, ...data });
      await audit('customer.create', 'customer', created);
      return created;
    }
    const [before] = await tx.select().from(customers).where(eq(customers.id, id)).for('update');
    if (!before) throw new AppError('notFound');
    await tx.update(customers).set(data).where(eq(customers.id, id));
    const changed = Object.entries(data).filter(([k, v]) => (v ?? null) !== before[k as keyof typeof data]).map(([k]) => k);
    await audit('customer.update', 'customer', id, undefined, { changed });
    return id;
  });

export const setCustomerDisabled = (caller: Caller, id: string, disabled: boolean) =>
  act(caller, 'customer.write', async ({ tx, audit }) => {
    const rows = await tx.update(customers).set({ disabled }).where(eq(customers.id, id)).returning({ id: customers.id });
    if (!rows.length) throw new AppError('notFound');
    await audit(disabled ? 'customer.disable' : 'customer.enable', 'customer', id);
  });

/** Audit entries for customers name fields but never hold their values, so deleting really removes the details. */
export const deleteCustomer = async (caller: Caller, id: string) => {
  try {
    await act(caller, 'customer.delete', async ({ tx, audit }) => {
      const rows = await tx.delete(customers).where(eq(customers.id, id)).returning({ id: customers.id });
      if (!rows.length) throw new AppError('notFound');
      await audit('customer.delete', 'customer', id);
    });
  } catch (e) {
    throw isForeignKeyViolation(e) ? new AppError('inUse') : e;
  }
};

/** The same phone number, or without one the same email, means the same customer. */
const customerKey = (raw: { phone?: string | null; email?: string | null }) =>
  raw.phone?.replace(/\D/g, '') || raw.email?.trim().toLowerCase() || undefined;

export const customerUpload: UploadTarget<z.output<typeof customerInput>> = {
  type: 'customer',
  columns: ['name', 'type', 'phone', 'email', 'taxId', 'address', 'notes'],
  async prepare({ tx }) {
    const rows = await tx.select().from(customers).orderBy(customers.createdAt);
    return {
      schema: z.preprocess((v) => {
        const raw = v as Record<string, string>;
        return { ...raw, type: raw.type?.trim().toLowerCase() || 'individual', email: raw.email?.trim() };
      }, customerInput),
      keyOf: customerKey,
      existing: new Map(rows.flatMap((r) => {
        const key = customerKey(r);
        return key ? [[key, { id: r.id, raw: {
          name: r.name, type: r.type, phone: r.phone ?? '', email: r.email ?? '', taxId: r.taxId ?? '', address: r.address ?? '', notes: r.notes ?? '',
        } }] as const] : [];
      })),
    };
  },
  insert: async ({ tx, businessId }, rows) => { await tx.insert(customers).values(rows.map(({ id, data }) => ({ id, businessId, ...data }))); },
  update: async ({ tx }, id, data) => { await tx.update(customers).set(data).where(eq(customers.id, id)); },
};
