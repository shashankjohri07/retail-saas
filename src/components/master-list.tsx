import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView, type Row } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listMaster, type MasterType } from '@/modules/platform';

const URL = { brand: 'brands', category: 'categories', unit: 'units' } as const;

/** Brand / category / unit list — all three share this page. */
export async function MasterList({ type, title, newLabel }: { type: MasterType; title: string; newLabel: string }) {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listMaster(caller, type);
  const list: Row[] = rows.map((r) => {
    const status = t(r.disabled ? 'ui.disabled' : 'ui.enabled');
    return { key: r.id, href: `/app/${URL[type]}/${r.id}`, cells: [{ text: r.name }, { text: status, node: <Indicator tone={r.disabled ? 'gray' : 'green'}>{status}</Indicator> }] };
  });
  return (
    <Page crumbs={[{ label: t('nav.masters') }, { label: title }]} title={title}
      actions={can('item.create') && <Link className="btn" href={`/app/${URL[type]}/new`}>+ {newLabel}</Link>}>
      <ListView filterBy={1} columns={[t('fields.name'), t('fields.status')]} rows={list} />
    </Page>
  );
}
