import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { DashboardCharts } from '@/components/charts';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { listBranches, listInvitations, listMembers } from '@/modules/platform';
import { dashboard } from '@/modules/reports';

export default async function Home() {
  const [t, { caller, business, can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  const money = moneyFormat(business.currency, business.locale);
  const [kpis, members, invites, branches] = await Promise.all([
    can('invoice.read') ? dashboard(caller, business.timezone) : null,
    can('user.read') ? listMembers(caller) : null,
    can('user.read') ? listInvitations(caller) : null,
    can('branch.read') ? listBranches(caller) : null,
  ]);
  const salesCards = kpis ? [
    { label: t('reports.today'), value: money(kpis.today.total), sub: t('reports.billsN', { n: kpis.today.count }), href: '/app/billing' },
    { label: t('reports.thisWeek'), value: money(kpis.week.total), sub: t('reports.billsN', { n: kpis.week.count }), href: '/app/reports/sales' },
    { label: t('reports.thisMonth'), value: money(kpis.month.total), sub: t('reports.billsN', { n: kpis.month.count }), href: '/app/reports/sales' },
    { label: t('reports.drafts'), value: kpis.drafts, href: '/app/billing' },
    ...(can('item.read') && kpis.lowStock > 0 ? [{ label: t('reports.lowStock'), value: kpis.lowStock, href: '/app/reports/low-stock', warn: true }] : []),
  ] : [];
  const counts = [
    members && { label: t('ui.members'), value: members.filter((m) => m.status === 'active').length, href: '/app/team' },
    invites && invites.length > 0 && { label: t('ui.invitations'), value: invites.length, href: '/app/team' },
    branches && { label: t('nav.branches'), value: branches.filter((b) => !b.archivedAt).length, href: '/app/branches' },
  ].filter((n) => !!n);
  const shortcuts = [
    can('invoice.create') && { label: t('billing.new'), href: '/app/billing/new' },
    modules.buying && can('receipt.create') && { label: t('receipts.new'), href: '/app/receipts/new' },
    can('item.create') && { label: t('items.new'), href: '/app/items/new' },
    can('customer.create') && { label: t('ui.newCustomer'), href: '/app/customers/new' },
    modules.buying && can('supplier.create') && { label: t('ui.newSupplier'), href: '/app/suppliers/new' },
    can('user.read') && can('user.create') && { label: t('ui.inviteTitle'), href: '/app/team/new' },
  ].filter((s) => !!s);
  type Card = { title: string; links: [string, string][] };
  const cards: Card[] = [
    can('invoice.read') && { title: t('ui.sellingCard'), links: [['sales', '/app/reports/sales'], ['billing', '/app/billing'], ['items', '/app/items'], ['customers', '/app/customers']] as [string, string][] },
    modules.buying && can('receipt.read') && { title: t('nav.buying'), links: [['purchases', '/app/reports/purchases'], ['receipts', '/app/receipts'], ['suppliers', '/app/suppliers']] as [string, string][] },
    (can('user.read') || can('role.read') || can('audit.read')) && { title: t('ui.usersCard'), links: ([can('user.read') && ['team', '/app/team'], can('role.read') && ['roles', '/app/roles'], can('role.read') && ['permissions', '/app/permissions'], can('audit.read') && ['audit', '/app/audit']].filter(Boolean)) as [string, string][] },
  ].filter((c): c is Card => !!c);
  return (
    <Page crumbs={[{ label: t('nav.home') }]} title={business.name}>
      {salesCards.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {salesCards.map((n) => (
            <Link key={n.label} href={n.href} className={`panel p-4 hover:border-neutral-400 ${('warn' in n && n.warn) ? '!border-amber-300 bg-amber-50/50' : ''}`}>
              <p className="text-xs text-neutral-500">{n.label}</p>
              <p className="mt-1.5 text-xl font-semibold text-neutral-900">{n.value}</p>
              {'sub' in n && n.sub && <p className="mt-0.5 text-xs text-neutral-500">{n.sub}</p>}
            </Link>
          ))}
        </div>
      )}
      {counts.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          {counts.map((n) => (
            <Link key={n.label} href={n.href} className="panel p-4 hover:border-neutral-400"><p className="text-xs text-neutral-500">{n.label}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{n.value}</p></Link>
          ))}
        </div>
      )}
      {shortcuts.length > 0 && (
        <section className="pt-2">
          <h2 className="mb-2 !text-base">{t('ui.shortcuts')}</h2>
          <div className="flex flex-wrap gap-x-8 gap-y-2">{shortcuts.map((s) => <Link key={s.href} href={s.href} className="inline-flex items-center gap-1 py-1 text-neutral-900 hover:underline">{s.label}<ArrowUpRight size={14} /></Link>)}</div>
        </section>
      )}
      <DashboardCharts />
      <section className="pt-2">
        <h2 className="mb-2 !text-base">{t('ui.reports')}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {cards.map((c) => (
            <div key={c.title} className="panel p-4">
              <h2 className="mb-2">{c.title}</h2>
              {c.links.map(([key, href]) => <Link key={key} href={href} className="block py-1 text-neutral-700 hover:text-neutral-900 hover:underline">{t(`nav.${key}` as 'nav.billing')}</Link>)}
            </div>
          ))}
        </div>
      </section>
    </Page>
  );
}
