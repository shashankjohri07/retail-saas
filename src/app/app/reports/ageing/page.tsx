import { getTranslations } from 'next-intl/server';
import { ageLabels, Stat } from '@/components/insights';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { stockAge, valueByAge } from '@/modules/reports';

const quantity = (n: number) => Math.round(n * 1000) / 1000;

export default async function StockAgeingReport() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await stockAge(caller, business.timezone);
  const money = moneyFormat(business.currency, business.locale);
  const labels = ageLabels(t('reports.days'), (n) => t('reports.olderThan', { n }));
  const valueIn = valueByAge(rows);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.ageing') }]} title={t('reports.ageing')}>
      {!rows.length ? <p className="py-16 text-center text-neutral-500">{t('reports.ageingEmpty')}</p> : (
        <>
          <p className="text-xs text-neutral-500">{t('reports.atCost')}</p>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            {labels.map((label, i) => <Stat key={label} label={label} value={money(valueIn[i]!)} />)}
          </div>
          <ListView filterBy={1}
            columns={[t('items.name'), t('stock.branch'), t('stock.qty'), ...labels, t('reports.oldestAge'), t('reports.stockValue')]}
            rows={rows.map((r) => ({
              key: `${r.itemId}:${r.branchId}`, href: `/app/reports/stock-ledger?item=${r.itemId}&branch=${r.branchId}`,
              cells: [
                { text: r.item },
                { text: r.branch },
                { text: `${r.qty} ${r.unit}`, sort: String(r.qty), align: 'end' as const },
                ...r.buckets.map((q) => ({ text: q ? String(quantity(q)) : '—', sort: String(q), align: 'end' as const })),
                { text: t('reports.daysN', { n: r.oldest }), sort: String(r.oldest), align: 'end' as const },
                { text: money(r.value), sort: String(r.value), align: 'end' as const },
              ],
            }))}
          />
        </>
      )}
    </Page>
  );
}
