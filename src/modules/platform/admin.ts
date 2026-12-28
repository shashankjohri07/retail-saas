import { eq } from 'drizzle-orm';
import { platformDb } from '@/db/client';
import { businesses, platformAdmins, platformAudit } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';

export const isPlatformAdmin = async (userId: string) =>
  (await platformDb().select().from(platformAdmins).where(eq(platformAdmins.userId, userId))).length > 0;

async function assertAdmin(userId: string) {
  if (!(await isPlatformAdmin(userId))) throw new AppError('forbidden');
}

/** Business metadata only. The database role cannot read anything inside a business. */
export async function listAllBusinesses(userId: string) {
  await assertAdmin(userId);
  return platformDb().select({
    id: businesses.id, name: businesses.name, country: businesses.country, currency: businesses.currency,
    status: businesses.status, taxStatus: businesses.taxStatus, createdAt: businesses.createdAt,
  }).from(businesses).orderBy(businesses.createdAt);
}

export async function setBusinessStatus(userId: string, businessId: string, status: 'active' | 'suspended') {
  await assertAdmin(userId);
  await platformDb().transaction(async (tx) => {
    await tx.update(businesses).set({ status }).where(eq(businesses.id, businessId));
    await tx.insert(platformAudit).values({ id: newId(), actorUserId: userId, action: `business.${status}`, businessId });
  });
}
