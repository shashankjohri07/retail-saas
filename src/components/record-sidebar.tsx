import type { RefType } from '@/modules/files';
import { Assignments } from './assignments';
import { Attachments } from './attachments';

/** Frappe-style right-side panel: Assign + Attachments. */
export async function RecordSidebar({ entityType, entityId }: { entityType: RefType; entityId: string }) {
  try {
    return (
      <aside className="panel space-y-5 p-4">
        <Assignments entityType={entityType} entityId={entityId} compact />
        <Attachments entityType={entityType} entityId={entityId} compact />
      </aside>
    );
  } catch (err) {
    console.error('RecordSidebar render failed:', err);
    return null;
  }
}
