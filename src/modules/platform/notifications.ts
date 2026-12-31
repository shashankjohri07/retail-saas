import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { scoped, type Tx } from '@/db/client';
import { notifications } from '@/db/schema';
import { newId } from '@/lib/id';

export type NotificationKind = 'approval' | 'assign' | 'comment' | 'assign.done';

export type EnqueueInput = {
  userId: string; businessId: string; kind: NotificationKind;
  refType?: string | null; refId?: string | null; message: string; link?: string | null;
};

/** Insert inside an existing tx (e.g. from a comment or an assignment write). */
export async function enqueueNotification(tx: Tx, input: EnqueueInput) {
  await tx.insert(notifications).values({
    id: newId(), businessId: input.businessId, userId: input.userId, kind: input.kind,
    refType: input.refType ?? null, refId: input.refId ?? null,
    message: input.message, link: input.link ?? null,
  });
}

/** Per-user, per-tenant. Doesn't go through `act()` — notifications are personal. */
export const listNotifications = (userId: string, businessId: string, opts?: { limit?: number; unread?: boolean }) =>
  scoped({ userId, businessId }, (tx) =>
    tx.select({
      id: notifications.id, kind: notifications.kind, refType: notifications.refType, refId: notifications.refId,
      message: notifications.message, link: notifications.link, readAt: notifications.readAt, createdAt: notifications.createdAt,
    }).from(notifications)
      .where(and(
        eq(notifications.userId, userId),
        eq(notifications.businessId, businessId),
        opts?.unread ? isNull(notifications.readAt) : undefined,
      ))
      .orderBy(desc(notifications.createdAt))
      .limit(opts?.limit ?? 50));

export const unreadCount = (userId: string, businessId: string) =>
  scoped({ userId, businessId }, async (tx) => {
    const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.businessId, businessId), isNull(notifications.readAt)));
    return row?.n ?? 0;
  });

export const markRead = (userId: string, businessId: string, ids: string[]) =>
  scoped({ userId, businessId }, async (tx) => {
    if (!ids.length) return;
    await tx.update(notifications).set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), eq(notifications.businessId, businessId),
        inArray(notifications.id, ids), isNull(notifications.readAt)));
  });

export const markAllRead = (userId: string, businessId: string) =>
  scoped({ userId, businessId }, async (tx) => {
    await tx.update(notifications).set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), eq(notifications.businessId, businessId), isNull(notifications.readAt)));
  });
