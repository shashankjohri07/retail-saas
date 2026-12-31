import { and, desc, eq, sql } from 'drizzle-orm';
import { assignments, comments, user } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { refLink } from './assignments';
import { act, type Caller } from './context';
import { enqueueNotification } from './notifications';

/** Owner of a referenced record — used to notify them on comments.
 *  Only the ledgers that track `created_by` are supported; others silently skip. */
const DOC_OWNER_TABLES: Record<string, string> = {
  invoice: 'invoices', receipt: 'purchase_receipts', payment: 'payments', return: 'sales_returns',
  lead: 'leads', quotation: 'sales_docs', sales_order: 'sales_docs', expense: 'expenses',
};
async function docOwner(tx: Parameters<Parameters<typeof act>[2]>[0]['tx'], refType: string, refId: string): Promise<string | null> {
  const table = DOC_OWNER_TABLES[refType];
  if (!table) return null;
  const rows = await tx.execute<{ created_by: string }>(
    sql`SELECT created_by FROM ${sql.identifier(table)} WHERE id = ${refId} LIMIT 1`,
  );
  return rows[0]?.created_by ?? null;
}

/** Comments on one record, oldest first — the timeline reads chronologically. */
export const listComments = (caller: Caller, refType: string, refId: string) =>
  act(caller, 'comment.read', ({ tx }) =>
    tx.select({ id: comments.id, body: comments.body, authorId: comments.author, author: user.name, createdAt: comments.createdAt })
      .from(comments).innerJoin(user, eq(user.id, comments.author))
      .where(and(eq(comments.refType, refType), eq(comments.refId, refId)))
      .orderBy(desc(comments.createdAt)));

export const addComment = (caller: Caller, input: { refType: string; refId: string; body: string }) =>
  act(caller, 'comment.write', async ({ tx, audit }) => {
    const body = input.body.trim();
    if (!body) throw new AppError('invalid', 'empty');
    if (body.length > 4000) throw new AppError('invalid', 'too long');
    const id = newId();
    await tx.insert(comments).values({
      id, businessId: caller.businessId, refType: input.refType, refId: input.refId,
      author: caller.userId, body,
    });
    await audit('comment.add', input.refType, input.refId, null, { commentId: id });

    // Notify the doc's creator + open assignees; dedupe and skip the commenter.
    const recipients = new Set<string>();
    const owner = await docOwner(tx, input.refType, input.refId);
    if (owner) recipients.add(owner);
    const openAssignees = await tx.select({ assignee: assignments.assignee }).from(assignments).where(and(
      eq(assignments.refType, input.refType), eq(assignments.refId, input.refId), eq(assignments.status, 'open'),
    ));
    for (const a of openAssignees) recipients.add(a.assignee);
    recipients.delete(caller.userId);
    if (recipients.size) {
      const [me] = await tx.select({ name: user.name }).from(user).where(eq(user.id, caller.userId));
      const label = input.refType.charAt(0).toUpperCase() + input.refType.slice(1);
      const link = refLink(input.refType, input.refId);
      for (const userId of recipients) {
        await enqueueNotification(tx, {
          userId, businessId: caller.businessId, kind: 'comment',
          refType: input.refType, refId: input.refId,
          message: `${me?.name ?? 'Someone'} commented on ${label}`,
          link,
        });
      }
    }
    return { id };
  });

export const deleteComment = (caller: Caller, id: string) =>
  act(caller, 'comment.delete', async ({ tx, audit }) => {
    const [row] = await tx.select({ refType: comments.refType, refId: comments.refId, author: comments.author }).from(comments).where(eq(comments.id, id));
    if (!row) throw new AppError('notFound');
    // Only the author or someone with delete rights can wipe it; RLS already scopes to tenant.
    if (row.author !== caller.userId) throw new AppError('forbidden');
    await tx.delete(comments).where(eq(comments.id, id));
    await audit('comment.delete', row.refType, row.refId, row, null);
  });
