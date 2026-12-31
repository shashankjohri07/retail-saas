import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { getItem, listItems, stockLedger } from '@/modules/stock';

export default async function StockLedgerReport({ searchParams }: { searchParams: Promise<{ item?: string; branch?: string }> }) {
  const [t, { caller, can, business, date }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const money = moneyFormat(business.currency, business.locale);
  const items = await listItems(caller);
  const itemId = sp.item ?? items[0]?.id;
  if (!itemId) {
    return (
      <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.stockLedger') }]} title={t('reports.stockLedger')}>
        <p className="text-neutral-500">{t('reports.stockLedgerEmpty')}</p>
      </Page>
    );
  }
  const [item, rows] = await Promise.all([getItem(caller, itemId), stockLedger(caller, itemId, sp.branch)]);
  let runningQty = 0; let runningValue = 0;
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.stockLedger') }]}
      title={`${t('reports.stockLedger')} — ${item?.name ?? ''}`}>
      <form className="mb-4 flex flex-wrap items-center gap-2" method="get">
        <select name="item" defaultValue={itemId} className="h-9 rounded border border-neutral-300 px-2 text-sm">
          {items.map((i) => (<option key={i.id} value={i.id}>{i.name}</option>))}
        </select>
        <button type="submit" className="btn btn-sm">Go</button>
        <Link href="/app/reports/stock-valuation" className="ml-auto text-sm text-blue-600 hover:underline">
          ← {t('reports.stockValuation')}
        </Link>
      </form>
      {!rows.length && <p className="text-neutral-500">{t('reports.stockLedgerEmpty')}</p>}
      {rows.length > 0 && (
        <ListView filterBy={1}
          columns={[t('reports.when'), t('stock.branch'), t('reports.reason'), t('stock.qty'), t('reports.avgCost'), t('reports.runningQty'), t('reports.runningValue')]}
          rows={rows.map((r) => {
            const qty = Number(r.qty);
            const c = Number(r.costPerUnit);
            runningQty += qty;
            runningValue += qty * c;
            return {
              key: r.id,
              cells: [
                { text: date.format(r.createdAt) },
                { text: r.branch },
                { text: r.reason },
                { text: String(qty) },
                { text: money(c) },
                { text: String(runningQty) },
                { text: money(runningValue) },
              ],
            };
          })}
        />
      )}
    </Page>
  );
}
