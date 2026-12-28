import { and, desc, eq } from 'drizzle-orm';
import { auditLogs, user } from '@/db/schema';
import { act, type Caller } from './context';

/** Newest first; pass a record to get only its history. */
export const listAudit = (caller: Caller, record?: { entityType: string; entityId: string }, limit = 200) =>
  act(caller, 'audit.read', ({ tx }) =>
    tx.select({ id: auditLogs.id, action: auditLogs.action, entityType: auditLogs.entityType, actor: user.name, createdAt: auditLogs.createdAt })
      .from(auditLogs).innerJoin(user, eq(user.id, auditLogs.actorUserId))
      .where(record && and(eq(auditLogs.entityType, record.entityType), eq(auditLogs.entityId, record.entityId)))
      .orderBy(desc(auditLogs.createdAt)).limit(limit));
