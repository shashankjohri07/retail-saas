import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Stat } from '@/components/insights';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { deadStock } from '@/modules/reports';

const CHOICES = [30, 60, 90, 180];

export default async function DeadStockReport({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('stock.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const days = CHOICES.includes(Number(sp.days)) ? Number(sp.days) : 90;
  const rows = await deadStock(caller, business.timezone, days);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.deadStock') }]} title={t('reports.deadStock')}>
      <nav className="flex flex-wrap items-center gap-2" aria-label={t('reports.unsoldFor')}>
        <span className="text-xs text-neutral-500">{t('reports.unsoldFor')}</span>
        {CHOICES.map((n) => (
          <Link key={n} className={n === days ? 'btn !h-8' : 'btn-quiet !h-8'} aria-current={n === days ? 'page' : undefined} href={`/app/reports/dead-stock?days=${n}`}>{t('reports.daysN', { n })}</Link>
        ))}
      </nav>
      {!rows.length ? <p className="py-16 text-center text-neutral-500">{t('reports.deadStockEmpty', { days })}</p> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label={t('reports.stuckValue')} value={money(rows.reduce((s, r) => s + r.value, 0))} />
            <Stat label={t('reports.itemsN')} value={new Set(rows.map((r) => r.itemId)).size} />
          </div>
          <ListView filterBy={1}
            columns={[t('items.name'), t('stock.branch'), t('stock.qty'), t('reports.lastSold'), t('reports.oldestAge'), t('reports.stockValue')]}
            rows={rows.map((r) => ({
              key: `${r.itemId}:${r.branchId}`, href: `/app/items/${r.itemId}`,
              cells: [
                { text: r.item },
                { text: r.branch },
                { text: `${r.qty} ${r.unit}`, sort: String(r.qty), align: 'end' as const },
                { text: r.idle === null ? t('reports.neverSold') : t('reports.daysAgo', { n: r.idle }), sort: String(r.idle ?? 999999), align: 'end' as const },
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
