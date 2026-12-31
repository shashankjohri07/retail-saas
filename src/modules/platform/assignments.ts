import { and, desc, eq, sql } from 'drizzle-orm';
import { assignments, user } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from './context';
import { enqueueNotification } from './notifications';

/** Where in the app a reference lives. Kept here so the bell and inbox can link to the record. */
const REF_PATHS: Record<string, string> = {
  invoice: '/app/billing', receipt: '/app/receipts', return: '/app/returns', payment: '/app/payments',
  customer: '/app/customers', supplier: '/app/suppliers', item: '/app/items',
  lead: '/app/leads', quotation: '/app/quotations', sales_order: '/app/sales-orders', expense: '/app/expenses',
};
export const refLink = (refType: string, refId: string) => {
  const base = REF_PATHS[refType];
  return base ? `${base}/${refId}` : null;
};

/** A short, human-readable tag for a record — used inside notification messages. */
const refLabel = (refType: string) => (refType.charAt(0).toUpperCase() + refType.slice(1)).replace('_', ' ');

export const listAssignmentsForRef = (caller: Caller, refType: string, refId: string) =>
  act(caller, 'assignment.read', ({ tx }) =>
    tx.select({
      id: assignments.id, assignee: assignments.assignee, assigneeName: user.name,
      assigner: assignments.assigner, description: assignments.description,
      status: assignments.status, createdAt: assignments.createdAt, doneAt: assignments.doneAt,
    }).from(assignments).innerJoin(user, eq(user.id, assignments.assignee))
      .where(and(eq(assignments.refType, refType), eq(assignments.refId, refId)))
      .orderBy(desc(assignments.createdAt)));

/** Open assignments for me across all records — for an inbox view. */
export const myOpenAssignments = (caller: Caller) =>
  act(caller, 'assignment.read', ({ tx }) =>
    tx.select({
      id: assignments.id, refType: assignments.refType, refId: assignments.refId,
      description: assignments.description, createdAt: assignments.createdAt,
      assigner: assignments.assigner,
    }).from(assignments)
      .where(and(eq(assignments.assignee, caller.userId), eq(assignments.status, 'open')))
      .orderBy(desc(assignments.createdAt)));

/** Teammates available to assign — gated on comment/assignment write, not user.read. */
export const listTeammates = (caller: Caller) =>
  act(caller, 'assignment.write', ({ tx }) =>
    tx.execute<{ id: string; name: string }>(sql`
      SELECT DISTINCT u.id, u.name
      FROM memberships m INNER JOIN auth_user u ON u.id = m.user_id
      WHERE m.business_id = ${caller.businessId} AND m.status = 'active'
      ORDER BY u.name`));

export const assign = (caller: Caller, input: { refType: string; refId: string; assignee: string; description?: string | null }) =>
  act(caller, 'assignment.write', async (actor) => {
    const description = input.description?.trim() || null;
    if (description && description.length > 1000) throw new AppError('invalid', 'too long');
    // Prevent duplicate open assignments to the same person on the same doc.
    const existing = await actor.tx.select({ id: assignments.id }).from(assignments).where(and(
      eq(assignments.refType, input.refType), eq(assignments.refId, input.refId),
      eq(assignments.assignee, input.assignee), eq(assignments.status, 'open'),
    ));
    if (existing.length) throw new AppError('duplicate');

    const id = newId();
    await actor.tx.insert(assignments).values({
      id, businessId: caller.businessId, refType: input.refType, refId: input.refId,
      assigner: caller.userId, assignee: input.assignee, description, status: 'open',
    });
    await actor.audit('assignment.add', input.refType, input.refId, null, { id, assignee: input.assignee });

    // Notify the assignee — skip self-assign so people don't ping themselves.
    if (input.assignee !== caller.userId) {
      const [me] = await actor.tx.select({ name: user.name }).from(user).where(eq(user.id, caller.userId));
      const link = refLink(input.refType, input.refId);
      await enqueueNotification(actor.tx, {
        userId: input.assignee, businessId: caller.businessId, kind: 'assign',
        refType: input.refType, refId: input.refId,
        message: `${me?.name ?? 'Someone'} assigned you to ${refLabel(input.refType)}`,
        link,
      });
    }
    return { id };
  });

export const completeAssignment = (caller: Caller, id: string) =>
  act(caller, 'assignment.write', async (actor) => {
    const [row] = await actor.tx.select().from(assignments).where(eq(assignments.id, id));
    if (!row) throw new AppError('notFound');
    if (row.status === 'done') return;
    // The assignee closes their own work; others need assignment.delete to override.
    if (row.assignee !== caller.userId && !actor.permissions.has('assignment.delete')) throw new AppError('forbidden');

    await actor.tx.update(assignments).set({ status: 'done', doneAt: new Date() }).where(eq(assignments.id, id));
    await actor.audit('assignment.complete', row.refType, row.refId, row, { status: 'done' });

    if (row.assigner !== caller.userId) {
      const [me] = await actor.tx.select({ name: user.name }).from(user).where(eq(user.id, caller.userId));
      await enqueueNotification(actor.tx, {
        userId: row.assigner, businessId: caller.businessId, kind: 'assign.done',
        refType: row.refType, refId: row.refId,
        message: `${me?.name ?? 'Someone'} completed ${refLabel(row.refType)}`,
        link: refLink(row.refType, row.refId),
      });
    }
  });

export const deleteAssignment = (caller: Caller, id: string) =>
  act(caller, 'assignment.write', async (actor) => {
    const [row] = await actor.tx.select().from(assignments).where(eq(assignments.id, id));
    if (!row) throw new AppError('notFound');
    // Assigner can unassign their own; others need assignment.delete.
    if (row.assigner !== caller.userId && !actor.permissions.has('assignment.delete')) throw new AppError('forbidden');
    await actor.tx.delete(assignments).where(eq(assignments.id, id));
    await actor.audit('assignment.remove', row.refType, row.refId, row, null);
  });
