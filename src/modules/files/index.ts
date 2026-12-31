import 'server-only';
import { createHash } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { files, user } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from '@/modules/platform';

export const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

export type RefType = 'invoice' | 'receipt' | 'return' | 'payment' | 'customer' | 'supplier' | 'item' | 'lead' | 'quotation' | 'sales_order' | 'expense';
export type FileRow = {
  id: string; refType: RefType; refId: string; filename: string; mimeType: string;
  sizeBytes: number; sha256: string; isPrivate: boolean; uploadedBy: string; uploadedAt: Date;
};

const uploaderName = sql<string>`coalesce(${user.name}, ${files.uploadedBy})`;

/** List every file attached to one record, newest first. */
export const listFiles = (caller: Caller, refType: RefType, refId: string) =>
  act(caller, 'file.read', ({ tx }) =>
    tx.select({
      id: files.id, refType: files.refType, refId: files.refId, filename: files.filename,
      mimeType: files.mimeType, sizeBytes: files.sizeBytes, sha256: files.sha256,
      isPrivate: files.isPrivate, uploadedBy: uploaderName, uploadedAt: files.uploadedAt,
    }).from(files).leftJoin(user, eq(user.id, files.uploadedBy))
      .where(and(eq(files.refType, refType), eq(files.refId, refId))).orderBy(desc(files.uploadedAt)),
  );

/** Every file in this business, newest first. Caller can filter in the UI. */
export const listAllFiles = (caller: Caller, limit = 500) =>
  act(caller, 'file.read', ({ tx }) =>
    tx.select({
      id: files.id, refType: files.refType, refId: files.refId, filename: files.filename,
      mimeType: files.mimeType, sizeBytes: files.sizeBytes, sha256: files.sha256,
      isPrivate: files.isPrivate, uploadedBy: uploaderName, uploadedAt: files.uploadedAt,
    }).from(files).leftJoin(user, eq(user.id, files.uploadedBy)).orderBy(desc(files.uploadedAt)).limit(limit),
  );

/** Store one attachment. Re-uploading the same filename for the same record replaces the content. */
export const uploadFile = (caller: Caller, input: { refType: RefType; refId: string; filename: string; mimeType: string; content: Buffer; isPrivate?: boolean }) =>
  act(caller, 'file.create', async ({ tx, audit }) => {
    if (input.content.byteLength === 0) throw new AppError('invalid', 'empty file');
    if (input.content.byteLength > MAX_FILE_BYTES) throw new AppError('uploadSize');
    const sha256 = createHash('sha256').update(input.content).digest('hex');
    const name = input.filename.slice(-200).replace(/[\x00-\x1f]/g, '').trim() || 'file';

    // Replace-on-same-name semantics: one filename per (business, ref) at a time.
    const [existing] = await tx.select({ id: files.id }).from(files)
      .where(and(eq(files.refType, input.refType), eq(files.refId, input.refId), eq(files.filename, name)));
    const id = existing?.id ?? newId();
    if (existing) {
      await tx.update(files).set({
        mimeType: input.mimeType.slice(0, 100), sizeBytes: input.content.byteLength, sha256,
        content: input.content, isPrivate: input.isPrivate ?? false, uploadedBy: caller.userId, uploadedAt: new Date(),
      }).where(eq(files.id, existing.id));
    } else {
      await tx.insert(files).values({
        id, businessId: caller.businessId,
        refType: input.refType, refId: input.refId, filename: name,
        mimeType: input.mimeType.slice(0, 100), sizeBytes: input.content.byteLength, sha256,
        content: input.content, isPrivate: input.isPrivate ?? false, uploadedBy: caller.userId,
      });
    }
    await audit('file.upload', 'file', id, null, { refType: input.refType, refId: input.refId, filename: name, sizeBytes: input.content.byteLength });
    return { id };
  });

/** Serve one file for download — returns { filename, mimeType, content }. */
export const downloadFile = (caller: Caller, id: string) =>
  act(caller, 'file.read', async ({ tx }) => {
    const [row] = await tx.select().from(files).where(eq(files.id, id));
    if (!row) throw new AppError('notFound');
    return { filename: row.filename, mimeType: row.mimeType, content: row.content as Buffer, isPrivate: row.isPrivate };
  });

export const deleteFile = (caller: Caller, id: string) =>
  act(caller, 'file.delete', async ({ tx, audit }) => {
    const [row] = await tx.select({ refType: files.refType, refId: files.refId, filename: files.filename }).from(files).where(eq(files.id, id));
    if (!row) throw new AppError('notFound');
    await tx.delete(files).where(eq(files.id, id));
    await audit('file.delete', 'file', id, row, null);
  });
