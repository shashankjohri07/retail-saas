import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { branches } from '@/db/schema';
import { AppError, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from './context';
import type { UploadTarget } from './upload';

export const branchInput = z.object({ name: z.string().trim().min(1).max(80), type: z.enum(['store', 'warehouse']) });

export const listBranches = (caller: Caller) =>
  act(caller, 'branch.read', ({ tx, branchIds }) =>
    tx.select().from(branches).where(branchIds.length ? inArray(branches.id, branchIds) : undefined).orderBy(branches.name));

export const createBranch = async (caller: Caller, input: z.input<typeof branchInput>) => {
  try {
    await act(caller, 'branch.create', async ({ tx, audit, branchIds }) => {
      if (branchIds.length) throw new AppError('forbidden'); // limited users cannot add branches
      const data = branchInput.parse(input);
      const id = newId();
      await tx.insert(branches).values({ id, businessId: caller.businessId, ...data });
      await audit('branch.create', 'branch', id, undefined, data);
    });
  } catch (e) {
    throw isUniqueViolation(e) ? new AppError('duplicate') : e;
  }
};

export const updateBranch = async (caller: Caller, id: string, input: z.input<typeof branchInput>) => {
  try {
    await act(caller, 'branch.write', async ({ tx, audit, branchIds }) => {
      if (branchIds.length && !branchIds.includes(id)) throw new AppError('forbidden');
      const data = branchInput.parse(input);
      const [before] = await tx.select().from(branches).where(eq(branches.id, id)).for('update');
      if (!before) throw new AppError('notFound');
      await tx.update(branches).set(data).where(eq(branches.id, id));
      await audit('branch.update', 'branch', id, before, data);
    });
  } catch (e) {
    throw isUniqueViolation(e) ? new AppError('duplicate') : e;
  }
};

/** Branch name is the key: users rename rarely, and branch-scoped uploads keep the alias stable. */
const branchKey = (raw: { name?: string | null }) => raw.name?.trim().toLowerCase() || undefined;

export const branchUpload: UploadTarget<z.output<typeof branchInput>> = {
  type: 'branch',
  columns: ['name', 'type'],
  async prepare({ tx, branchIds }) {
    if (branchIds.length) throw new AppError('forbidden'); // same rule as createBranch
    const rows = await tx.select().from(branches);
    return {
      schema: z.preprocess((v) => {
        const raw = v as Record<string, string>;
        return { ...raw, type: raw.type?.trim().toLowerCase() || 'store' };
      }, branchInput),
      keyOf: branchKey,
      existing: new Map(rows.flatMap((r) => {
        const key = branchKey(r);
        return key ? [[key, { id: r.id, raw: { name: r.name, type: r.type } }] as const] : [];
      })),
    };
  },
  insert: async ({ tx, businessId }, rows) => { await tx.insert(branches).values(rows.map(({ id, data }) => ({ id, businessId, ...data }))); },
  update: async ({ tx }, id, data) => { await tx.update(branches).set(data).where(eq(branches.id, id)); },
};

export const setBranchArchived = (caller: Caller, id: string, archived: boolean) =>
  act(caller, 'branch.write', async ({ tx, audit, branchIds }) => {
    if (branchIds.length && !branchIds.includes(id)) throw new AppError('forbidden');
    const rows = await tx.update(branches).set({ archivedAt: archived ? new Date() : null }).where(eq(branches.id, id)).returning();
    if (!rows.length) throw new AppError('notFound');
    await audit(archived ? 'branch.archive' : 'branch.restore', 'branch', id);
  });
