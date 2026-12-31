import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import type { RefType } from '@/modules/files';
import { Assignments } from './assignments';
import { Attachments } from './attachments';

/** Frappe-style right-side panel: Assign + Attachments + Created / Last edited metadata. */
export async function RecordSidebar({ entityType, entityId, createdBy, createdAt, updatedBy, updatedAt }: {
  entityType: RefType; entityId: string;
  createdBy?: string | null; createdAt?: Date | null;
  updatedBy?: string | null; updatedAt?: Date | null;
}) {
  try {
    const [t, { date }] = await Promise.all([getTranslations(), pageContext()]);
    const showEdited = updatedBy && updatedAt;
    const showCreated = createdBy && createdAt;
    const showAnyMeta = showEdited || createdAt;
    return (
      <aside className="panel space-y-5 p-4">
        <Assignments entityType={entityType} entityId={entityId} compact />
        <Attachments entityType={entityType} entityId={entityId} compact />
        {showAnyMeta && (
          <div className="space-y-1 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
            {showEdited && <p>{t('ui.lastEditedBy')} <span className="text-neutral-700">{updatedBy}</span> · {date.format(updatedAt!)}</p>}
            {showCreated ? (
              <p>{t('ui.createdBy')} <span className="text-neutral-700">{createdBy}</span> · {date.format(createdAt!)}</p>
            ) : createdAt ? (
              <p>{t('ui.createdBy')} · {date.format(createdAt)}</p>
            ) : null}
          </div>
        )}
      </aside>
    );
  } catch (err) {
    console.error('RecordSidebar render failed:', err);
    return null;
  }
}
