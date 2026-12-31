import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { lowStock } from '@/modules/reports';

export default async function LowStockReport() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await lowStock(caller);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.lowStock') }]} title={t('reports.lowStock')}>
      {!rows.length && <p className="py-16 text-center text-neutral-500">{t('reports.lowStockEmpty')}</p>}
      {rows.length > 0 && (
        <ListView filterBy={1}
          columns={[t('items.name'), 'SKU', t('items.reorderLevel'), t('stock.qty')]}
          rows={rows.map((r) => ({
            key: r.itemId, href: `/app/items/${r.itemId}`,
            cells: [
              { text: r.name },
              { text: r.sku },
              { text: `${Number(r.reorderLevel)} ${r.unit}`, sort: String(r.reorderLevel), align: 'end' as const },
              { text: `${Number(r.onHand)} ${r.unit}`, sort: String(r.onHand), align: 'end' as const },
            ],
          }))}
        />
      )}
    </Page>
  );
}
