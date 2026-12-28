import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { brands, categories, units } from '@/db/schema';
import { AppError, isForeignKeyViolation, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from './context';

/** Named lists items can be linked to. All three share the same shape. */
const TABLES = { brand: brands, category: categories, unit: units } as const;
export type MasterType = keyof typeof TABLES;
export type MasterRow = { id: string; businessId: string; name: string; disabled: boolean; createdAt: Date };

const nameInput = z.object({ name: z.string().trim().min(1).max(80) });
const explain = (e: unknown) => (isUniqueViolation(e) ? new AppError('duplicate') : isForeignKeyViolation(e) ? new AppError('inUse') : e);

export const listMaster = (caller: Caller, type: MasterType): Promise<MasterRow[]> =>
  act(caller, 'item.read', ({ tx }) => tx.select().from(TABLES[type]).orderBy(TABLES[type].name)) as Promise<MasterRow[]>;

export const getMaster = (caller: Caller, type: MasterType, id: string): Promise<MasterRow | null> =>
  act(caller, 'item.read', async ({ tx }) => {
    if (!z.uuid().safeParse(id).success) return null;
    const rows = await tx.select().from(TABLES[type]).where(eq(TABLES[type].id, id));
    return (rows[0] as MasterRow | undefined) ?? null;
  });

export const saveMaster = async (caller: Caller, type: MasterType, input: unknown, id?: string): Promise<string> => {
  try {
    return await act(caller, id ? 'item.write' : 'item.create', async ({ tx, audit, businessId }) => {
      const { name } = nameInput.parse(input);
      if (!id) {
        const created = newId();
        await tx.insert(TABLES[type]).values({ id: created, businessId, name });
        await audit(`${type}.create`, type, created, undefined, { name });
        return created;
      }
      const [before] = await tx.select().from(TABLES[type]).where(eq(TABLES[type].id, id)).for('update');
      if (!before) throw new AppError('notFound');
      await tx.update(TABLES[type]).set({ name }).where(eq(TABLES[type].id, id));
      await audit(`${type}.update`, type, id, before, { name });
      return id;
    });
  } catch (e) {
    throw explain(e);
  }
};

export const setMasterDisabled = (caller: Caller, type: MasterType, id: string, disabled: boolean) =>
  act(caller, 'item.write', async ({ tx, audit }) => {
    const rows = await tx.update(TABLES[type]).set({ disabled }).where(eq(TABLES[type].id, id)).returning({ id: TABLES[type].id });
    if (!rows.length) throw new AppError('notFound');
    await audit(`${type}.${disabled ? 'disable' : 'enable'}`, type, id);
  });

export const deleteMaster = async (caller: Caller, type: MasterType, id: string) => {
  try {
    await act(caller, 'item.delete', async ({ tx, audit }) => {
      const rows = await tx.delete(TABLES[type]).where(eq(TABLES[type].id, id)).returning({ id: TABLES[type].id });
      if (!rows.length) throw new AppError('notFound');
      await audit(`${type}.delete`, type, id);
    });
  } catch (e) {
    throw explain(e);
  }
};

/** What the item form offers in its dropdowns. */
export const activeMasters = (caller: Caller) =>
  act(caller, 'item.read', async ({ tx }) => {
    const only = async (table: typeof brands) =>
      (await tx.select({ id: table.id, name: table.name }).from(table).where(eq(table.disabled, false)).orderBy(table.name));
    return { brands: await only(brands), categories: await only(categories), units: await only(units) };
  });
