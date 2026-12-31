import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { approvalRules, approvals, memberships, roles, user } from '@/db/schema';
import { AppError, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from './context';
import { enqueueNotification } from './notifications';

export const APPROVAL_DOCS = ['invoice', 'quotation', 'sales_order'] as const;
export type ApprovalDoc = (typeof APPROVAL_DOCS)[number];

export const ruleInput = z.object({
  docType: z.enum(APPROVAL_DOCS), minTotal: z.number().int().min(0).max(1e15), step: z.number().int().min(1).max(9), roleId: z.uuid(),
});

export const listApprovalRules = (caller: Caller) =>
  act(caller, 'settings.read', ({ tx }) =>
    tx.select({ id: approvalRules.id, docType: approvalRules.docType, minTotal: approvalRules.minTotal, step: approvalRules.step, roleId: approvalRules.roleId, role: roles.name })
      .from(approvalRules).innerJoin(roles, eq(roles.id, approvalRules.roleId)).orderBy(asc(approvalRules.docType), asc(approvalRules.step)));

/** Roles a rule can name. */
export const approverRoles = (caller: Caller) =>
  act(caller, 'settings.read', ({ tx }) => tx.select({ id: roles.id, name: roles.name }).from(roles).orderBy(asc(roles.name)));

export const saveApprovalRule = async (caller: Caller, input: z.input<typeof ruleInput>) => {
  try {
    await act(caller, 'settings.write', async ({ tx, audit, businessId }) => {
      const data = ruleInput.parse(input);
      const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.id, data.roleId));
      if (!role) throw new AppError('invalid');
      const id = newId();
      await tx.insert(approvalRules).values({ id, businessId, ...data });
      await audit('approvalRule.create', 'approval_rule', id, undefined, data);
    });
  } catch (e) {
    throw isUniqueViolation(e) ? new AppError('duplicate') : e;
  }
};

export const deleteApprovalRule = (caller: Caller, id: string) =>
  act(caller, 'settings.write', async ({ tx, audit }) => {
    const [row] = await tx.delete(approvalRules).where(eq(approvalRules.id, id)).returning();
    if (!row) throw new AppError('notFound');
    await audit('approvalRule.delete', 'approval_rule', id, row);
  });

export async function myRoleId(actor: Actor) {
  const [me] = await actor.tx.select({ roleId: memberships.roleId }).from(memberships)
    .where(and(eq(memberships.businessId, actor.businessId), eq(memberships.userId, actor.userId)));
  return me?.roleId;
}

/** Rules this document still has to pass, lowest step first. An approval counts only for the exact content it was given for. */
export async function pendingRules(actor: Actor, docType: ApprovalDoc, docId: string, total: number, fingerprint: string) {
  const rules = await actor.tx.select().from(approvalRules).where(eq(approvalRules.docType, docType)).orderBy(asc(approvalRules.step));
  const given = await actor.tx.select({ step: approvals.step }).from(approvals).where(and(
    eq(approvals.docType, docType), eq(approvals.docId, docId), eq(approvals.fingerprint, fingerprint), eq(approvals.decision, 'approved')));
  const done = new Set(given.map((g) => g.step));
  return rules.filter((r) => total >= r.minTotal && !done.has(r.step));
}

async function record(actor: Actor, docType: ApprovalDoc, docId: string, step: number, fingerprint: string, decision: 'approved' | 'rejected') {
  await actor.tx.insert(approvals).values({ id: newId(), businessId: actor.businessId, docType, docId, step, fingerprint, decision, decidedBy: actor.userId });
}

const PATHS: Record<ApprovalDoc, string> = { invoice: '/app/billing', quotation: '/app/quotations', sales_order: '/app/sales-orders' };
const NAMES: Record<ApprovalDoc, string> = { invoice: 'bill', quotation: 'quotation', sales_order: 'sales order' };

async function askRole(actor: Actor, roleId: string, docType: ApprovalDoc, docId: string) {
  const people = await actor.tx.select({ userId: memberships.userId }).from(memberships)
    .where(and(eq(memberships.roleId, roleId), eq(memberships.status, 'active')));
  const [me] = await actor.tx.select({ name: user.name }).from(user).where(eq(user.id, actor.userId));
  for (const p of people.filter((x) => x.userId !== actor.userId)) {
    await enqueueNotification(actor.tx, {
      userId: p.userId, businessId: actor.businessId, kind: 'approval', refType: docType, refId: docId,
      message: `${me?.name ?? 'Someone'} needs your approval for a ${NAMES[docType]}`, link: `${PATHS[docType]}/${docId}`,
    });
  }
}

/**
 * Called when someone submits. Steps their own role covers are passed on the spot (the Owner covers all).
 * Returns true when nothing is left; otherwise tells the next approver.
 */
export async function passApprovals(actor: Actor, docType: ApprovalDoc, docId: string, total: number, fingerprint: string) {
  let pending = await pendingRules(actor, docType, docId, total, fingerprint);
  const mine = await myRoleId(actor);
  while (pending.length && (actor.isOwner || pending[0]!.roleId === mine)) {
    await record(actor, docType, docId, pending[0]!.step, fingerprint, 'approved');
    pending = pending.slice(1);
  }
  if (!pending.length) return true;
  await askRole(actor, pending[0]!.roleId, docType, docId);
  await actor.audit(`${docType}.awaiting_approval`, docType, docId, undefined, { total });
  return false;
}

/** The current approver passes or rejects a waiting document. `more` is true while further steps remain. */
export async function decideApproval(actor: Actor, docType: ApprovalDoc, doc: { id: string; total: number; fingerprint: string; createdBy: string }, approve: boolean) {
  const pending = await pendingRules(actor, docType, doc.id, doc.total, doc.fingerprint);
  const next = pending[0];
  if (next && !actor.isOwner && next.roleId !== (await myRoleId(actor))) throw new AppError('forbidden');
  await record(actor, docType, doc.id, next?.step ?? 0, doc.fingerprint, approve ? 'approved' : 'rejected');
  await actor.audit(`${docType}.${approve ? 'approve' : 'reject'}`, docType, doc.id, undefined, { total: doc.total, step: next?.step });
  const rest = approve ? pending.slice(1) : [];
  if (rest.length) await askRole(actor, rest[0]!.roleId, docType, doc.id);
  else if (doc.createdBy !== actor.userId) {
    const [me] = await actor.tx.select({ name: user.name }).from(user).where(eq(user.id, actor.userId));
    await enqueueNotification(actor.tx, {
      userId: doc.createdBy, businessId: actor.businessId, kind: 'approval', refType: docType, refId: doc.id,
      message: `${me?.name ?? 'Someone'} ${approve ? 'approved' : 'rejected'} your ${NAMES[docType]}`, link: `${PATHS[docType]}/${doc.id}`,
    });
  }
  return { more: rest.length > 0 };
}
