import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { scoped } from '@/db/client';
import { businessModules } from '@/db/schema';
import { act, type Caller } from './context';

export const ALL_MODULES = ['stock', 'buying', 'accounts', 'gst', 'crm'] as const;
export type Module = (typeof ALL_MODULES)[number];
export type ModuleFlags = Record<Module, boolean>;

export const modulesInput = z.object({ stock: z.boolean(), buying: z.boolean(), accounts: z.boolean(), gst: z.boolean(), crm: z.boolean() });

/** Reads inside and outside a tenant transaction; Selling is always on. */
export async function readModules(businessId: string): Promise<ModuleFlags> {
  const rows = await scoped({ businessId }, (tx) => tx.select().from(businessModules).where(eq(businessModules.businessId, businessId)));
  const row = rows[0];
  return { stock: row?.stock ?? true, buying: row?.buying ?? false, accounts: row?.accounts ?? false, gst: row?.gst ?? false, crm: row?.crm ?? true };
}

export const updateModules = (caller: Caller, input: z.input<typeof modulesInput>) =>
  act(caller, 'settings.write', async ({ tx, audit, businessId }) => {
    const data = modulesInput.parse(input);
    await tx.insert(businessModules).values({ businessId, ...data }).onConflictDoUpdate({ target: businessModules.businessId, set: data });
    await audit('modules.update', 'business', businessId, undefined, data);
  });
