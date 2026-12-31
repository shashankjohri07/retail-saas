import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { salesByDay, topItems } from '@/modules/reports';

const DAY = 86400000;
function defaultRange(timezone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const now = Date.now();
  return { from: fmt.format(new Date(now - 29 * DAY)), to: fmt.format(new Date(now)) };
}

export default async function SalesReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const sp = await searchParams;
  const def = defaultRange(business.timezone);
  const from = sp.from || def.from;
  const to = sp.to || def.to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) notFound();
  if (from > to) redirect(`/app/reports/sales?from=${to}&to=${from}`);
  const money = moneyFormat(business.currency, business.locale);
  const [byDay, top] = await Promise.all([salesByDay(caller, business.timezone, { from, to }), topItems(caller, { from, to })]);
  const totals = byDay.reduce((s, r) => ({ count: s.count + r.count, total: s.total + Number(r.total) }), { count: 0, total: 0 });
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.sales') }]} title={t('reports.sales')}>
      <RangeForm from={from} to={to} path="/app/reports/sales" labels={{ from: t('reports.from'), to: t('reports.to'), apply: t('ui.apply'), reset: t('ui.reset') }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('billing.total')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{money(totals.total)}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('reports.billsN', { n: totals.count })}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{totals.count}</p></div>
      </div>
      <section>
        <h2 className="mb-2 !text-base">{t('reports.byDay')}</h2>
        <ListView columns={[t('billing.date'), t('reports.billsN', { n: 0 }).replace(/\d+\s?/, '').trim() || t('billing.number'), t('billing.total')]}
          rows={byDay.map((r) => ({ key: r.day, cells: [{ text: r.day }, { text: String(r.count), sort: String(r.count), align: 'end' as const }, { text: money(Number(r.total)), sort: String(r.total), align: 'end' as const }] }))} />
      </section>
      <section>
        <h2 className="mb-2 !text-base">{t('reports.topItems')}</h2>
        <ListView columns={[t('billing.item'), 'SKU', t('billing.qty'), t('reports.revenue')]}
          rows={top.map((r) => ({
            key: r.itemId, href: `/app/items/${r.itemId}`,
            cells: [{ text: r.name }, { text: r.sku }, { text: `${Number(r.qty)} ${r.unit}`, sort: String(r.qty), align: 'end' as const }, { text: money(Number(r.revenue)), sort: String(r.revenue), align: 'end' as const }],
          }))} />
      </section>
    </Page>
  );
}

function RangeForm({ from, to, path, labels }: { from: string; to: string; path: string; labels: { from: string; to: string; apply: string; reset: string } }) {
  return (
    <form className="flex flex-wrap items-end gap-3" method="get" action={path}>
      <label className="text-xs text-neutral-500">{labels.from}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
      <label className="text-xs text-neutral-500">{labels.to}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
      <button className="btn !h-8">{labels.apply}</button>
      <Link className="btn-quiet !h-8" href={path}>{labels.reset}</Link>
    </form>
  );
}
