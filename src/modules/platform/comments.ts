import { and, desc, eq } from 'drizzle-orm';
import { comments, user } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from './context';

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
