import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listBranches } from '@/modules/platform';

export default async function Branches() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('branch.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listBranches(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.branches') }]} title={t('nav.branches')} actions={
      <>
        {can('branch.upload') && can('branch.create') && <Link className="btn-quiet" href="/app/upload/branch">{t('upload.button')}</Link>}
        {can('branch.create') && <Link className="btn" href="/app/branches/new">+ {t('ui.newBranch')}</Link>}
      </>
    }>
      <ListView
        filterBy={1}
        columns={[t('fields.name'), t('fields.status'), t('fields.type')]}
        rows={rows.map((b) => {
          const status = t(b.archivedAt ? 'ui.archived' : 'platform.active');
          return { key: b.id, href: `/app/branches/${b.id}`, cells: [{ text: b.name }, { text: status, node: <Indicator tone={b.archivedAt ? 'gray' : 'green'}>{status}</Indicator> }, { text: t(`fields.${b.type}`) }] };
        })}
      />
    </Page>
  );
}
