import { getTranslations } from 'next-intl/server';
import { Avatar } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listAudit } from '@/modules/platform';

export const auditLabel = (action: string) => `audit.${action.replace('.', '_')}`;

/** The history of one record, from the audit log. */
export async function Activity({ entityType, entityId }: { entityType: string; entityId: string }) {
  const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('audit.read')) return null;
  const rows = await listAudit(caller, { entityType, entityId });
  return (
    <section className="px-1">
      <h2 className="mb-3">{t('ui.activity')}</h2>
      <ol className="relative ms-3 space-y-4 border-s border-neutral-200">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-2 ps-6">
            <span className="absolute -start-3"><Avatar name={r.actor} /></span>
            <span><strong className="font-medium text-neutral-900">{r.actor}</strong> {t(auditLabel(r.action))} · <span className="text-neutral-500">{date.format(r.createdAt)}</span></span>
          </li>
        ))}
        {!rows.length && <li className="ps-6 text-neutral-500">{t('ui.empty')}</li>}
      </ol>
    </section>
  );
}
