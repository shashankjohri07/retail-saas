import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { DashboardCharts } from '@/components/charts';
import { HomeInsights } from '@/components/home-insights';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { dashboard, paymentModeSplit } from '@/modules/reports';
import { outstandingByCustomer } from '@/modules/selling';

export default async function Home() {
  const [t, { caller, business, can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  const money = moneyFormat(business.currency, business.locale);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: business.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [kpis, received, dues] = await Promise.all([
    can('invoice.read') ? dashboard(caller, business.timezone) : null,
    can('payment.read') ? paymentModeSplit(caller, { from: today, to: today }) : null,
    can('payment.read') ? outstandingByCustomer(caller) : null,
  ]);
  const sum = (rows: { total?: number; outstanding?: number }[]) => rows.reduce((n, r) => n + Number(r.total ?? r.outstanding), 0);
  // What an owner checks first: today's sales, the money that came in, and what is still owed.
  const salesCards = [
    ...(kpis ? [{ label: t('reports.today'), value: money(kpis.today.total), sub: t('reports.billsN', { n: kpis.today.count }), href: '/app/billing' }] : []),
    ...(received ? [{ label: t('reports.received'), value: money(sum(received)), href: '/app/payments' }] : []),
    ...(dues ? [{ label: t('reports.udhaar'), value: money(sum(dues)), href: '/app/reports/outstanding' }] : []),
    ...(kpis ? [
      { label: t('reports.thisWeek'), value: money(kpis.week.total), sub: t('reports.billsN', { n: kpis.week.count }), href: '/app/reports/sales' },
      { label: t('reports.thisMonth'), value: money(kpis.month.total), sub: t('reports.billsN', { n: kpis.month.count }), href: '/app/reports/sales' },
      { label: t('reports.drafts'), value: kpis.drafts, href: '/app/billing' },
    ] : []),
    ...(kpis && can('item.read') && kpis.lowStock > 0 ? [{ label: t('reports.lowStock'), value: kpis.lowStock, href: '/app/reports/low-stock', warn: true }] : []),
  ];
  const shortcuts = [
    can('invoice.create') && { label: t('billing.new'), href: '/app/billing/new' },
    modules.buying && can('receipt.create') && { label: t('receipts.new'), href: '/app/receipts/new' },
    can('item.create') && { label: t('items.new'), href: '/app/items/new' },
    can('customer.create') && { label: t('ui.newCustomer'), href: '/app/customers/new' },
    modules.buying && can('supplier.create') && { label: t('ui.newSupplier'), href: '/app/suppliers/new' },
    can('user.read') && can('user.create') && { label: t('ui.inviteTitle'), href: '/app/team/new' },
  ].filter((s) => !!s);
  return (
    <Page crumbs={[{ label: t('nav.home') }]} title={business.name}>
      {salesCards.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {salesCards.map((n) => (
            <Link key={n.label} href={n.href} className={`panel p-3 hover:border-neutral-400 ${('warn' in n && n.warn) ? '!border-amber-300 bg-amber-50/50' : ''}`}>
              <p className="text-xs text-neutral-500">{n.label}</p>
              <p className="mt-1 text-lg font-semibold text-neutral-900">{n.value}</p>
              {'sub' in n && n.sub && <p className="mt-0.5 text-xs text-neutral-500">{n.sub}</p>}
            </Link>
          ))}
        </div>
      )}
      <HomeInsights />
      {shortcuts.length > 0 && (
        <section className="pt-2">
          <h2 className="mb-2 !text-base">{t('ui.shortcuts')}</h2>
          <div className="flex flex-wrap gap-x-8 gap-y-2">{shortcuts.map((s) => <Link key={s.href} href={s.href} className="inline-flex items-center gap-1 py-1 text-neutral-900 hover:underline">{s.label}<ArrowUpRight size={14} /></Link>)}</div>
        </section>
      )}
      <DashboardCharts />
    </Page>
  );
}
