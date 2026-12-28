import { and, eq } from 'drizzle-orm';
import { scoped, type Tx } from '@/db/client';
import { auditLogs, branches, businesses, memberships, roles } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { PERMISSIONS, type Permission } from './permissions';

export type Caller = { userId: string; businessId: string };

export type Actor = Caller & {
  tx: Tx;
  isOwner: boolean;
  permissions: ReadonlySet<string>;
  /** Empty means every branch. */
  branchIds: string[];
  audit: (action: string, entityType: string, entityId: string, before?: unknown, after?: unknown) => Promise<void>;
};

/**
 * The single path for reading or changing business data: membership, status and permission are
 * checked inside the same transaction as the work. `null` means any active member.
 */
export const act = <T>(caller: Caller, permission: Permission | null, fn: (actor: Actor) => Promise<T>) =>
  scoped(caller, async (tx) => {
    const [me] = await tx
      .select({ isOwner: roles.isOwner, permissions: roles.permissions, branchIds: memberships.branchIds, status: businesses.status })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .innerJoin(businesses, eq(businesses.id, memberships.businessId))
      .where(and(eq(memberships.businessId, caller.businessId), eq(memberships.userId, caller.userId), eq(memberships.status, 'active')));
    if (!me) throw new AppError('notMember');
    if (me.status !== 'active') throw new AppError('suspended');

    const permissions = new Set<string>(me.isOwner ? PERMISSIONS : me.permissions);
    if (permission && !permissions.has(permission)) throw new AppError('forbidden');

    return fn({
      ...caller, tx, permissions, isOwner: me.isOwner, branchIds: me.branchIds,
      audit: async (action, entityType, entityId, before, after) => {
        await tx.insert(auditLogs).values({
          id: newId(), businessId: caller.businessId, actorUserId: caller.userId, action, entityType, entityId, before, after,
        });
      },
    });
  });

/** For work that needs more than the one permission given to `act`. */
export function assertCan(actor: Actor, permission: Permission) {
  if (!actor.permissions.has(permission)) throw new AppError('forbidden');
}

/** Nobody may hand out, or take control of, more than they hold themselves. */
export function assertWithin(actor: Actor, grant: { permissions: string[]; isOwner?: boolean; branchIds?: string[] }) {
  if (actor.isOwner) return;
  const tooMuch = grant.isOwner || grant.permissions.some((p) => !actor.permissions.has(p));
  const tooWide = grant.branchIds !== undefined && actor.branchIds.length > 0 &&
    (grant.branchIds.length === 0 || grant.branchIds.some((id) => !actor.branchIds.includes(id)));
  if (tooMuch || tooWide) throw new AppError('escalation');
}

export async function assertBranches(actor: Actor, ids: string[]) {
  const known = await actor.tx.select({ id: branches.id }).from(branches);
  if (ids.some((id) => !known.some((b) => b.id === id))) throw new AppError('invalid');
}

export const getAccess = (caller: Caller) =>
  act(caller, null, async ({ permissions, isOwner }) => ({ permissions: [...permissions], isOwner }));
