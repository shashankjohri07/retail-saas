import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { purchasesByDay, purchasesBySupplier } from '@/modules/reports';

const DAY = 86400000;
function defaultRange(timezone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const now = Date.now();
  return { from: fmt.format(new Date(now - 29 * DAY)), to: fmt.format(new Date(now)) };
}

export default async function PurchaseReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('receipt.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const sp = await searchParams;
  const def = defaultRange(business.timezone);
  const from = sp.from || def.from;
  const to = sp.to || def.to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) notFound();
  if (from > to) redirect(`/app/reports/purchases?from=${to}&to=${from}`);
  const money = moneyFormat(business.currency, business.locale);
  const [byDay, bySupplier] = await Promise.all([purchasesByDay(caller, business.timezone, { from, to }), purchasesBySupplier(caller, { from, to })]);
  const totals = byDay.reduce((s, r) => ({ count: s.count + r.count, total: s.total + Number(r.total) }), { count: 0, total: 0 });
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.purchases') }]} title={t('reports.purchases')}>
      <form className="flex flex-wrap items-end gap-3" method="get" action="/app/reports/purchases">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
        <Link className="btn-quiet !h-8" href="/app/reports/purchases">{t('ui.reset')}</Link>
      </form>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('billing.total')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{money(totals.total)}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('reports.receiptsN', { n: totals.count })}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{totals.count}</p></div>
      </div>
      <section>
        <h2 className="mb-2 !text-base">{t('reports.byDay')}</h2>
        <ListView columns={[t('billing.date'), t('receipts.number'), t('billing.total')]}
          rows={byDay.map((r) => ({ key: r.day, cells: [{ text: dayFormat(business.locale)(r.day), sort: r.day }, { text: String(r.count), sort: String(r.count), align: 'end' as const }, { text: money(Number(r.total)), sort: String(r.total), align: 'end' as const }] }))} />
      </section>
      <section>
        <h2 className="mb-2 !text-base">{t('reports.bySupplier')}</h2>
        <ListView columns={[t('receipts.supplier'), t('receipts.number'), t('billing.total')]}
          rows={bySupplier.map((r) => ({
            key: r.supplierId, href: `/app/suppliers/${r.supplierId}`,
            cells: [{ text: r.name }, { text: String(r.count), sort: String(r.count), align: 'end' as const }, { text: money(Number(r.total)), sort: String(r.total), align: 'end' as const }],
          }))} />
      </section>
    </Page>
  );
}
