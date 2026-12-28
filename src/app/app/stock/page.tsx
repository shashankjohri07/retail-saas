import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { stockOnHand } from '@/modules/stock';

export default async function Stock() {
  const [t, { caller, can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.stock) notFound();
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await stockOnHand(caller);
  return (
    <Page crumbs={[{ label: t('nav.stock') }]} title={t('nav.stock')}
      actions={can('stock.adjust') && <Link className="btn" href="/app/stock/opening">{t('stock.openingTitle')}</Link>}>
      <ListView filterBy={1} columns={[t('items.name'), t('stock.branch'), t('stock.qty')]}
        rows={rows.map((r) => ({
          key: `${r.itemId}:${r.branchId}`, href: `/app/items/${r.itemId}`,
          cells: [{ text: r.item }, { text: r.branch }, { text: `${Number(r.qty)} ${r.unit}`, sort: String(r.qty) }],
        }))} />
    </Page>
  );
}
