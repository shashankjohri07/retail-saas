import { and, eq, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import { suppliers } from '@/db/schema';
import { AppError, isForeignKeyViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller, type UploadTarget } from '@/modules/platform';

const optional = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const supplierInput = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(['individual', 'company']),
  phone: optional(30),
  email: z.union([z.literal('').transform(() => null), z.string().trim().toLowerCase().pipe(z.email())]).nullish(),
  taxId: optional(40),
  address: optional(300),
  notes: optional(1000),
});
export type SupplierInput = z.input<typeof supplierInput>;

export const listSuppliers = (caller: Caller) =>
  act(caller, 'supplier.read', ({ tx }) => tx.select().from(suppliers).orderBy(suppliers.name));

/** Lightweight catalog for client-side pickers. */
export const supplierCatalog = (caller: Caller) =>
  act(caller, 'supplier.read', ({ tx }) =>
    tx.select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
      .from(suppliers).where(eq(suppliers.disabled, false)).orderBy(suppliers.name).limit(5000));

export const getSupplier = (caller: Caller, id: string) =>
  act(caller, 'supplier.read', async ({ tx }) =>
    (z.uuid().safeParse(id).success ? (await tx.select().from(suppliers).where(eq(suppliers.id, id)))[0] : undefined) ?? null);

export const saveSupplier = (caller: Caller, input: SupplierInput, id?: string) =>
  act(caller, id ? 'supplier.write' : 'supplier.create', async ({ tx, audit }) => {
    const data = supplierInput.parse(input);
    if (!id) {
      const created = newId();
      await tx.insert(suppliers).values({ id: created, businessId: caller.businessId, ...data });
      await audit('supplier.create', 'supplier', created);
      return created;
    }
    const [before] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for('update');
    if (!before) throw new AppError('notFound');
    await tx.update(suppliers).set(data).where(eq(suppliers.id, id));
    const changed = Object.entries(data).filter(([k, v]) => (v ?? null) !== before[k as keyof typeof data]).map(([k]) => k);
    await audit('supplier.update', 'supplier', id, undefined, { changed });
    return id;
  });

export const setSupplierDisabled = (caller: Caller, id: string, disabled: boolean) =>
  act(caller, 'supplier.write', async ({ tx, audit }) => {
    const rows = await tx.update(suppliers).set({ disabled }).where(eq(suppliers.id, id)).returning({ id: suppliers.id });
    if (!rows.length) throw new AppError('notFound');
    await audit(disabled ? 'supplier.disable' : 'supplier.enable', 'supplier', id);
  });

export const deleteSupplier = async (caller: Caller, id: string) => {
  try {
    await act(caller, 'supplier.delete', async ({ tx, audit }) => {
      const rows = await tx.delete(suppliers).where(eq(suppliers.id, id)).returning({ id: suppliers.id });
      if (!rows.length) throw new AppError('notFound');
      await audit('supplier.delete', 'supplier', id);
    });
  } catch (e) {
    throw isForeignKeyViolation(e) ? new AppError('inUse') : e;
  }
};

const supplierKey = (raw: { phone?: string | null; email?: string | null }) =>
  raw.phone?.replace(/\D/g, '') || raw.email?.trim().toLowerCase() || undefined;

export const supplierUpload: UploadTarget<z.output<typeof supplierInput>> = {
  type: 'supplier',
  columns: ['name', 'type', 'phone', 'email', 'taxId', 'address', 'notes'],
  async prepare({ tx }) {
    const rows = await tx.select().from(suppliers).orderBy(suppliers.createdAt);
    return {
      schema: z.preprocess((v) => {
        const raw = v as Record<string, string>;
        return { ...raw, type: raw.type?.trim().toLowerCase() || 'company', email: raw.email?.trim() };
      }, supplierInput),
      keyOf: supplierKey,
      existing: new Map(rows.flatMap((r) => {
        const key = supplierKey(r);
        return key ? [[key, { id: r.id, raw: {
          name: r.name, type: r.type, phone: r.phone ?? '', email: r.email ?? '', taxId: r.taxId ?? '', address: r.address ?? '', notes: r.notes ?? '',
        } }] as const] : [];
      })),
    };
  },
  insert: async ({ tx, businessId }, rows) => { await tx.insert(suppliers).values(rows.map(({ id, data }) => ({ id, businessId, ...data }))); },
  update: async ({ tx }, id, data) => { await tx.update(suppliers).set(data).where(eq(suppliers.id, id)); },
};

export const searchSuppliers = (caller: Caller, text: string) =>
  act(caller, 'supplier.read', async ({ tx }) => {
    const q = z.string().trim().max(120).parse(text);
    const base = tx.select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone }).from(suppliers);
    if (!q) return base.where(eq(suppliers.disabled, false)).orderBy(suppliers.name).limit(8);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    return base.where(and(eq(suppliers.disabled, false), or(ilike(suppliers.name, like), ilike(suppliers.phone, like)))).orderBy(suppliers.name).limit(8);
  });
