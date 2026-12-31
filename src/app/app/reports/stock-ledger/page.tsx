import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { getItem, listItems, stockLedger } from '@/modules/stock';

export default async function StockLedgerReport({ searchParams }: { searchParams: Promise<{ item?: string; branch?: string }> }) {
  const [t, { caller, can, business, date }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const money = moneyFormat(business.currency, business.locale);
  const items = await listItems(caller);
  const itemId = sp.item ?? items[0]?.id;
  const crumbs = [{ label: t('reports.title'), href: '/app' }, { label: t('reports.stockLedger') }];
  const actions = (
    <Link href="/app/reports/stock-valuation" className="btn-quiet">
      ← {t('reports.stockValuation')}
    </Link>
  );
  if (!itemId) {
    return (
      <Page crumbs={crumbs} title={t('reports.stockLedger')} actions={actions}>
        <p className="text-neutral-500">{t('reports.stockLedgerEmpty')}</p>
      </Page>
    );
  }
  const [item, rows] = await Promise.all([getItem(caller, itemId), stockLedger(caller, itemId, sp.branch)]);
  let runningQty = 0; let runningValue = 0;
  return (
    <Page crumbs={crumbs} title={`${t('reports.stockLedger')} — ${item?.name ?? ''}`} actions={actions}>
      <form className="flex flex-wrap items-end gap-2" method="get">
        <div className="w-56">
          <Select name="item" value={itemId}
            options={items.map((i) => ({ value: i.id, label: i.name }))} />
        </div>
        <button type="submit" className="btn">{t('ui.apply')}</button>
      </form>
      {!rows.length && <p className="py-16 text-center text-neutral-500">{t('reports.stockLedgerEmpty')}</p>}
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
                { text: String(qty), align: 'end' as const, sort: String(qty) },
                { text: money(c), align: 'end' as const, sort: String(c) },
                { text: String(runningQty), align: 'end' as const, sort: String(runningQty) },
                { text: money(runningValue), align: 'end' as const, sort: String(runningValue) },
              ],
            };
          })}
        />
      )}
    </Page>
  );
}
