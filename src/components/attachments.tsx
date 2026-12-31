import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { listFiles, type RefType } from '@/modules/files';
import { AttachmentsClient } from './attachments-client';

/** Attachments on any doctype. Never crashes the parent page — logs and returns null on failure. */
export async function Attachments({ entityType, entityId, compact }: { entityType: RefType; entityId: string; compact?: boolean }) {
  try {
    const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
    if (!can('file.read')) return null;
    const rows = await listFiles(caller, entityType, entityId).catch(() => []);
    return (
      <AttachmentsClient
        entityType={entityType}
        entityId={entityId}
        compact={compact}
        canCreate={can('file.create')}
        canDelete={can('file.delete')}
        heading={t('files.heading')}
        empty={t('files.empty')}
        addLabel={t('files.add')}
        dropHint={t('files.dropHint')}
        privateLabel={t('files.private')}
        deleteLabel={t('actions.delete')}
        confirmDelete={t('confirm.deleteFile')}
        files={rows.map((r) => ({
          id: r.id, filename: r.filename, mimeType: r.mimeType, sizeBytes: r.sizeBytes,
          isPrivate: r.isPrivate, uploadedAt: date.format(r.uploadedAt),
        }))}
      />
    );
  } catch (err) {
    console.error('Attachments render failed:', err);
    return null;
  }
}
