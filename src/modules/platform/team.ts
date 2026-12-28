import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { scoped } from '@/db/client';
import { auditLogs, businesses, invitations, memberships, roles, user } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertBranches, assertWithin, type Actor, type Caller } from './context';

export const inviteInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  roleId: z.uuid(),
  branchIds: z.array(z.uuid()).default([]),
});

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const open = () => and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date()));

export const listMembers = (caller: Caller) =>
  act(caller, 'user.read', ({ tx }) =>
    tx.select({
      id: memberships.id, userId: memberships.userId, name: user.name, email: user.email,
      roleId: memberships.roleId, roleName: roles.name, status: memberships.status, branchIds: memberships.branchIds,
    }).from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(sql`${memberships.status} <> 'removed'`)
      .orderBy(user.name));

export const listInvitations = (caller: Caller) =>
  act(caller, 'user.read', ({ tx }) =>
    tx.select({ id: invitations.id, email: invitations.email, roleName: roles.name, expiresAt: invitations.expiresAt })
      .from(invitations).innerJoin(roles, eq(roles.id, invitations.roleId)).where(open()).orderBy(desc(invitations.expiresAt)));

/** People offered roles to assign: needs user rights, not the right to manage roles. */
export const listAssignableRoles = (caller: Caller) =>
  act(caller, 'user.read', ({ tx }) => tx.select({ id: roles.id, name: roles.name }).from(roles).orderBy(roles.name));

async function findRole(actor: Actor, id: string) {
  const [role] = await actor.tx.select().from(roles).where(eq(roles.id, id));
  if (!role) throw new AppError('notFound');
  return role;
}

/** Returns the one-time token; only its hash is stored. */
export const invite = (caller: Caller, input: z.input<typeof inviteInput>) =>
  act(caller, 'user.create', async (actor) => {
    const data = inviteInput.parse(input);
    const role = await findRole(actor, data.roleId);
    await assertBranches(actor, data.branchIds);
    assertWithin(actor, { ...role, branchIds: data.branchIds });

    const [existing] = await actor.tx.select({ status: memberships.status }).from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId)).where(eq(user.email, data.email));
    if (existing && existing.status !== 'removed') throw new AppError('alreadyMember');

    await actor.tx.update(invitations).set({ revokedAt: new Date() }).where(and(eq(invitations.email, data.email), open()));
    const token = randomBytes(32).toString('base64url');
    const id = newId();
    await actor.tx.insert(invitations).values({
      id, businessId: caller.businessId, ...data, tokenHash: hash(token), invitedBy: caller.userId,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    });
    await actor.audit('user.invite', 'invitation', id, undefined, data);
    return token;
  });

export const revokeInvitation = (caller: Caller, id: string) =>
  act(caller, 'user.create', async (actor) => {
    const [row] = await actor.tx.select().from(invitations).where(and(eq(invitations.id, id), open()));
    if (!row) throw new AppError('notFound');
    assertWithin(actor, { ...(await findRole(actor, row.roleId)), branchIds: row.branchIds });
    await actor.tx.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, id));
    await actor.audit('user.inviteRevoke', 'invitation', id);
  });

export async function findInvitation(token: string) {
  const tokenHash = hash(token);
  const found = await scoped({}, (tx) => tx.execute<{ id: string | null }>(sql`select invitation_business(${tokenHash}) as id`));
  const businessId = found[0]?.id;
  if (!businessId) return null;
  return scoped({ businessId }, async (tx) => {
    const [row] = await tx.select({ email: invitations.email, businessName: businesses.name, roleName: roles.name })
      .from(invitations)
      .innerJoin(businesses, eq(businesses.id, invitations.businessId))
      .innerJoin(roles, eq(roles.id, invitations.roleId))
      .where(and(eq(invitations.tokenHash, tokenHash), open()));
    return row ? { ...row, businessId, tokenHash } : null;
  });
}

export async function acceptInvitation(userId: string, token: string) {
  const found = await findInvitation(token);
  if (!found) throw new AppError('inviteInvalid');
  const { businessId, tokenHash } = found;
  await scoped({ userId, businessId }, async (tx) => {
    const [me] = await tx.select().from(user).where(eq(user.id, userId));
    if (!me?.emailVerified || me.email !== found.email) throw new AppError('inviteEmail');
    // Claiming first makes the link single use even if accepted twice at once.
    const [claimed] = await tx.update(invitations).set({ acceptedAt: new Date() })
      .where(and(eq(invitations.tokenHash, tokenHash), open())).returning();
    if (!claimed) throw new AppError('inviteInvalid');
    const values = { roleId: claimed.roleId, branchIds: claimed.branchIds, status: 'active' as const };
    await tx.insert(memberships).values({ id: newId(), businessId, userId, ...values })
      .onConflictDoUpdate({ target: [memberships.businessId, memberships.userId], set: values, setWhere: eq(memberships.status, 'removed') });
    await tx.insert(auditLogs).values({
      id: newId(), businessId, actorUserId: userId, action: 'user.join', entityType: 'user', entityId: userId,
    });
  });
  return businessId;
}

export const memberChange = z.object({
  roleId: z.uuid().optional(),
  branchIds: z.array(z.uuid()).optional(),
  status: z.enum(['active', 'blocked', 'removed']).optional(),
});

export const updateMember = (caller: Caller, id: string, input: z.input<typeof memberChange>) =>
  act(caller, input.status === 'removed' ? 'user.delete' : 'user.write', async (actor) => {
    const change = memberChange.parse(input);
    // Lock the business so two requests cannot each remove "the other" Owner.
    await actor.tx.execute(sql`select 1 from ${businesses} where id = ${caller.businessId} for update`);
    const [target] = await actor.tx.select().from(memberships).where(eq(memberships.id, id));
    if (!target || target.status === 'removed') throw new AppError('notFound');

    const current = await findRole(actor, target.roleId);
    assertWithin(actor, { ...current, branchIds: target.branchIds });
    const next = change.roleId ? await findRole(actor, change.roleId) : current;
    const branchIds = change.branchIds ?? target.branchIds;
    await assertBranches(actor, branchIds);
    assertWithin(actor, { ...next, branchIds });

    const losesOwner = current.isOwner && (!next.isOwner || (change.status ?? 'active') !== 'active');
    if (losesOwner) {
      const owners = await actor.tx.select({ id: memberships.id }).from(memberships)
        .innerJoin(roles, eq(roles.id, memberships.roleId))
        .where(and(eq(roles.isOwner, true), eq(memberships.status, 'active')));
      if (owners.length <= 1) throw new AppError('lastOwner');
    }
    await actor.tx.update(memberships).set(change).where(eq(memberships.id, id));
    await actor.audit('user.update', 'user', target.userId,
      { roleId: target.roleId, status: target.status, branchIds: target.branchIds }, change);
  });
