import 'server-only';
import { and, eq } from 'drizzle-orm';
import { cache } from 'react';
import { businesses, businessModules, roles, memberships } from '@/db/schema';
import { scoped } from '@/db/client';
import { AppError } from '@/lib/errors';
import { PERMISSIONS, type Permission } from '@/modules/platform/permissions';
import { requireCaller } from './session';

/**
 * Per-request context for every /app page: membership + business + module flags in one
 * transaction. React cache() dedups it so the layout and the page itself share one trip.
 */
export const pageContext = cache(async () => {
  const caller = await requireCaller();
  const { access, business, modules } = await scoped(caller, async (tx) => {
    const [me] = await tx
      .select({ isOwner: roles.isOwner, permissions: roles.permissions, status: businesses.status })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .innerJoin(businesses, eq(businesses.id, memberships.businessId))
      .where(and(eq(memberships.businessId, caller.businessId), eq(memberships.userId, caller.userId), eq(memberships.status, 'active')));
    if (!me) throw new AppError('notMember');
    if (me.status !== 'active') throw new AppError('suspended');
    const [bus, mod] = await Promise.all([
      tx.select().from(businesses).where(eq(businesses.id, caller.businessId)).then((r) => r[0]!),
      tx.select().from(businessModules).where(eq(businessModules.businessId, caller.businessId)).then((r) => r[0]),
    ]);
    return {
      access: { permissions: me.isOwner ? [...PERMISSIONS] : me.permissions, isOwner: me.isOwner },
      business: bus,
      modules: { stock: mod?.stock ?? true, buying: mod?.buying ?? false, accounts: mod?.accounts ?? false, gst: mod?.gst ?? false, crm: mod?.crm ?? true },
    };
  });
  const can = (p: Permission) => access.permissions.includes(p);
  const date = new Intl.DateTimeFormat(business.locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: business.timezone });
  return { caller, business, can, date, modules };
});
