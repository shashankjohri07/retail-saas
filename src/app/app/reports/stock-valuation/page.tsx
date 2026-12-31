import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { stockValuation } from '@/modules/stock';

export default async function StockValuationReport() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = (await stockValuation(caller)).filter((r) => Number(r.qty) !== 0);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.stockValuation') }]} title={t('reports.stockValuation')}>
      {!rows.length && <p className="py-16 text-center text-neutral-500">{t('reports.stockValuationEmpty')}</p>}
      {rows.length > 0 && (
        <ListView filterBy={1}
          columns={[t('items.name'), 'SKU', t('stock.branch'), t('stock.qty'), t('reports.avgCost'), t('reports.value')]}
          rows={rows.map((r) => {
            const qty = Number(r.qty);
            const value = Number(r.value);
            const avg = qty > 0 ? value / qty : 0;
            return {
              key: `${r.itemId}:${r.branchId}`, href: `/app/reports/stock-ledger?item=${r.itemId}&branch=${r.branchId}`,
              cells: [
                { text: r.item },
                { text: r.sku },
                { text: r.branch },
                { text: `${qty} ${r.unit}`, sort: String(qty), align: 'end' as const },
                { text: money(Math.round(avg)), sort: String(avg), align: 'end' as const },
                { text: money(value), sort: String(value), align: 'end' as const },
              ],
            };
          })}
        />
      )}
    </Page>
  );
}
