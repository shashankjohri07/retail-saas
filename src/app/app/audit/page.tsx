import { getTranslations } from 'next-intl/server';
import { auditLabel } from '@/components/activity';
import { ListView } from '@/components/list-view';
import { Avatar, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listAudit } from '@/modules/platform';

export default async function Audit() {
  const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('audit.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listAudit(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.audit') }]} title={t('nav.audit')}>
      <ListView filterBy={1} columns={[t('fields.who'), t('fields.what'), t('fields.when')]}
        rows={rows.map((r) => ({
          key: r.id,
          cells: [{ text: r.actor, node: <span className="flex items-center gap-2"><Avatar name={r.actor} />{r.actor}</span> }, { text: t(auditLabel(r.action)) }, { text: date.format(r.createdAt), sort: r.createdAt.toISOString() }],
        }))} />
    </Page>
  );
}
