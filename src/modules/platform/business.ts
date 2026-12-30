import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { scoped } from '@/db/client';
import { auditLogs, branches, businesses, items, memberships, rateLimit, roles } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from './context';
import { DEFAULT_ROLES } from './permissions';
import { isValidGstin, taxProvider, type TaxProvider, type TaxRecord } from './tax-id';

const supported = (check: () => unknown) => {
  try { check(); return true; } catch { return false; }
};

export const businessInput = z.object({
  name: z.string().trim().min(2).max(100),
  country: z.string().regex(/^[A-Z]{2}$/),
  currency: z.string().refine((c) => Intl.supportedValuesOf('currency').includes(c)),
  timezone: z.string().refine((z_) => supported(() => new Intl.DateTimeFormat('en', { timeZone: z_ }))),
  locale: z.string().refine((l) => supported(() => new Intl.Locale(l))),
  address: z.string().trim().max(300).optional(),
  printFormat: z.enum(['thermal_58', 'thermal_80', 'a4']).optional(),
  approvalThreshold: z.coerce.number().int().min(0).max(1e15).optional(),
  allowMultiCurrency: z.coerce.boolean().optional(),
  logoUrl: z.string().trim().url().max(500).or(z.literal('')).transform((v) => v || null).nullish(),
  printHeader: z.string().trim().max(500).or(z.literal('')).transform((v) => v || null).nullish(),
  printFooter: z.string().trim().max(2000).or(z.literal('')).transform((v) => v || null).nullish(),
  printDeclaration: z.string().trim().max(1000).or(z.literal('')).transform((v) => v || null).nullish(),
});

export async function createBusiness(userId: string, input: z.input<typeof businessInput>) {
  const data = businessInput.parse(input);
  const id = newId();
  await scoped({ userId, businessId: id }, async (tx) => {
    await tx.insert(businesses).values({ id, ...data });
    const ownerRole = newId();
    await tx.insert(roles).values([
      { id: ownerRole, businessId: id, name: 'Owner', permissions: [], isOwner: true },
      ...DEFAULT_ROLES.map((r) => ({ id: newId(), businessId: id, ...r })),
    ]);
    await tx.insert(memberships).values({ id: newId(), businessId: id, userId, roleId: ownerRole });
    await tx.insert(branches).values({ id: newId(), businessId: id, name: 'Main store', type: 'store' });
    await tx.insert(auditLogs).values({
      id: newId(), businessId: id, actorUserId: userId, action: 'business.create', entityType: 'business', entityId: id, after: data,
    });
  });
  return id;
}

export const listMyBusinesses = (userId: string) =>
  scoped({ userId }, (tx) =>
    tx.select({ id: businesses.id, name: businesses.name, status: businesses.status }).from(businesses)
      .where(sql`exists (select 1 from ${memberships} m where m.business_id = ${businesses.id} and m.user_id = ${userId} and m.status = 'active')`)
      .orderBy(businesses.name));

export const getBusiness = (caller: Caller) =>
  act(caller, null, async ({ tx }) => (await tx.select().from(businesses).where(eq(businesses.id, caller.businessId)))[0]!);

export const updateBusiness = (caller: Caller, input: z.input<typeof businessInput>) =>
  act(caller, 'settings.write', async ({ tx, audit }) => {
    const data = businessInput.parse(input);
    const [before] = await tx.select().from(businesses).where(eq(businesses.id, caller.businessId));
    // Prices are stored in the currency's smallest unit, so changing it would silently change every price.
    if (before!.currency !== data.currency && (await tx.select({ id: items.id }).from(items).limit(1)).length) throw new AppError('currencyLocked');
    await tx.update(businesses).set(data).where(eq(businesses.id, caller.businessId));
    await audit('business.update', 'business', caller.businessId, before, data);
  });

export type TaxLookup =
  | { status: 'found'; gstin: string; record: TaxRecord }
  | { status: 'notFound' }
  | { status: 'unavailable'; gstin: string };

const LOOKUPS_PER_HOUR = 10;

/** First step of setup, before a business exists. Limited per user because real lookups cost money. */
export async function lookupTaxId(userId: string, raw: string, provider: TaxProvider = taxProvider): Promise<TaxLookup> {
  const gstin = raw.trim().toUpperCase();
  if (!isValidGstin(gstin)) throw new AppError('gstin');

  const now = Date.now();
  const expired = sql`${rateLimit.lastRequest} < ${now - 3_600_000}`;
  const [use] = await scoped({ userId }, (tx) =>
    tx.insert(rateLimit).values({ id: newId(), key: `gst:${userId}`, count: 1, lastRequest: now })
      .onConflictDoUpdate({
        target: rateLimit.key,
        set: {
          count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
          lastRequest: sql`case when ${expired} then ${now} else ${rateLimit.lastRequest} end`,
        },
      }).returning({ count: rateLimit.count }));
  if (use!.count > LOOKUPS_PER_HOUR) throw new AppError('tooMany');

  try {
    const record = await provider.lookup(gstin);
    return record ? { status: 'found', gstin, record } : { status: 'notFound' };
  } catch {
    return { status: 'unavailable', gstin };
  }
}

/**
 * Optional check of a GST number. A match shows the number exists, not who owns it.
 * A provider outage leaves the business unverified so that it can be retried.
 */
export async function verifyTaxId(caller: Caller, raw: string, provider: TaxProvider = taxProvider) {
  await act(caller, 'settings.write', async () => {}); // authorise before calling out
  const gstin = raw.trim().toUpperCase();
  if (!isValidGstin(gstin)) throw new AppError('gstin');

  let record;
  try {
    record = await provider.lookup(gstin);
  } catch {
    record = undefined;
  }
  const taxStatus = record ? ('verified' as const) : record === null ? ('failed' as const) : ('unverified' as const);

  await act(caller, 'settings.write', async ({ tx, audit }) => {
    const change = { taxId: gstin, taxStatus, legalName: record?.legalName ?? null, tradeName: record?.tradeName ?? null };
    // An address the Owner typed or corrected wins over the fetched one.
    const address = record && sql`coalesce(nullif(${businesses.address}, ''), ${record.address})`;
    await tx.update(businesses).set({ ...change, ...(address && { address }) }).where(eq(businesses.id, caller.businessId));
    await audit('business.taxCheck', 'business', caller.businessId, undefined, change);
  });
  return taxStatus;
}
