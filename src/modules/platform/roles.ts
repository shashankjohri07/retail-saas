import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { approvalRules, invitations, memberships, roles } from '@/db/schema';
import { AppError, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertWithin, type Actor, type Caller } from './context';
import { PERMISSIONS, withRead, type Permission } from './permissions';

export const roleInput = z.object({ name: z.string().trim().min(2).max(50), permissions: z.array(z.enum(PERMISSIONS)).transform(withRead) });

export const listRoles = (caller: Caller) => act(caller, 'role.read', ({ tx }) => tx.select().from(roles).orderBy(roles.name));

async function editableRole(actor: Actor, id: string) {
  const [role] = await actor.tx.select().from(roles).where(eq(roles.id, id)).for('update');
  if (!role) throw new AppError('notFound');
  if (role.isOwner) throw new AppError('forbidden');
  assertWithin(actor, role);
  return role;
}

export const saveRole = async (caller: Caller, input: z.input<typeof roleInput>, id?: string) => {
  try {
    await act(caller, id ? 'role.write' : 'role.create', async (actor) => {
      const data = roleInput.parse(input);
      assertWithin(actor, data);
      if (id) {
        const before = await editableRole(actor, id);
        await actor.tx.update(roles).set(data).where(eq(roles.id, id));
        await actor.audit('role.update', 'role', id, before, data);
      } else {
        const newRole = newId();
        await actor.tx.insert(roles).values({ id: newRole, businessId: caller.businessId, ...data });
        await actor.audit('role.create', 'role', newRole, undefined, data);
      }
    });
  } catch (e) {
    throw isUniqueViolation(e) ? new AppError('duplicate') : e;
  }
};

/** One tick in the permission manager. Taking away read takes away everything on that record type. */
export const setPermission = (caller: Caller, roleId: string, permission: Permission, allowed: boolean) =>
  act(caller, 'role.write', async (actor) => {
    const parsed = z.enum(PERMISSIONS).parse(permission);
    const role = await editableRole(actor, roleId);
    const current = role.permissions as Permission[];
    const type = parsed.split('.')[0];
    const permissions = allowed ? withRead([...current, parsed])
      : current.filter((p) => (parsed.endsWith('.read') ? !p.startsWith(`${type}.`) : p !== parsed));
    assertWithin(actor, { permissions });
    await actor.tx.update(roles).set({ permissions }).where(eq(roles.id, roleId));
    await actor.audit('role.update', 'role', roleId, { permissions: current }, { permissions });
  });

export const deleteRole = (caller: Caller, id: string) =>
  act(caller, 'role.delete', async (actor) => {
    const role = await editableRole(actor, id);
    const [member] = await actor.tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.roleId, id)).limit(1);
    const [invite] = await actor.tx.select({ id: invitations.id }).from(invitations).where(eq(invitations.roleId, id)).limit(1);
    const [rule] = await actor.tx.select({ id: approvalRules.id }).from(approvalRules).where(eq(approvalRules.roleId, id)).limit(1);
    if (member || invite || rule) throw new AppError('roleInUse');
    await actor.tx.delete(roles).where(eq(roles.id, id));
    await actor.audit('role.delete', 'role', id, role);
  });
