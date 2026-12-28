import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listBranches, listInvitations, listMembers } from '@/modules/platform';
import { listCustomers } from '@/modules/selling';

export default async function Home() {
  const [t, { caller, business, can }] = await Promise.all([getTranslations(), pageContext()]);
  const [customers, members, invites, branches] = await Promise.all([
    can('customer.read') ? listCustomers(caller) : null,
    can('user.read') ? listMembers(caller) : null,
    can('user.read') ? listInvitations(caller) : null,
    can('branch.read') ? listBranches(caller) : null,
  ]);
  const numbers = [
    customers && { label: t('nav.customers'), value: customers.filter((c) => !c.disabled).length, href: '/app/customers' },
    members && { label: t('ui.members'), value: members.filter((m) => m.status === 'active').length, href: '/app/team' },
    invites && { label: t('ui.invitations'), value: invites.length, href: '/app/team' },
    branches && { label: t('nav.branches'), value: branches.filter((b) => !b.archivedAt).length, href: '/app/branches' },
  ].filter((n) => !!n);
  const shortcuts = [
    can('invoice.create') && { label: t('billing.new'), href: '/app/billing/new' },
    can('item.create') && { label: t('items.new'), href: '/app/items/new' },
    can('customer.create') && { label: t('ui.newCustomer'), href: '/app/customers/new' },
    can('user.read') && can('user.create') && { label: t('ui.inviteTitle'), href: '/app/team/new' },
    can('role.create') && { label: t('ui.newRole'), href: '/app/roles/new' },
    can('branch.create') && { label: t('ui.newBranch'), href: '/app/branches/new' },
  ].filter((s) => !!s);
  const cards = [
    { title: t('ui.sellingCard'), links: [can('invoice.read') && ['billing', '/app/billing'], can('item.read') && ['items', '/app/items'], can('customer.read') && ['customers', '/app/customers']] },
    { title: t('ui.usersCard'), links: [can('user.read') && ['team', '/app/team'], can('role.read') && ['roles', '/app/roles'], can('role.read') && ['permissions', '/app/permissions'], can('audit.read') && ['audit', '/app/audit']] },
    { title: t('ui.businessCard'), links: [can('settings.read') && ['settings', '/app/settings'], can('branch.read') && ['branches', '/app/branches']] },
  ].map((c) => ({ ...c, links: c.links.filter((l) => !!l) })).filter((c) => c.links.length);
  return (
    <Page crumbs={[{ label: t('nav.home') }]} title={business.name}>
      <div className="grid gap-4 sm:grid-cols-4">
        {numbers.map((n) => (
          <Link key={n.label} href={n.href} className="panel p-4 hover:border-neutral-400"><p className="text-xs text-neutral-500">{n.label}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{n.value}</p></Link>
        ))}
      </div>
      {shortcuts.length > 0 && (
        <section className="pt-2">
          <h2 className="mb-2 !text-base">{t('ui.shortcuts')}</h2>
          <div className="flex flex-wrap gap-x-8 gap-y-2">{shortcuts.map((s) => <Link key={s.href} href={s.href} className="inline-flex items-center gap-1 py-1 text-neutral-900 hover:underline">{s.label}<ArrowUpRight size={14} /></Link>)}</div>
        </section>
      )}
      <section className="pt-2">
        <h2 className="mb-2 !text-base">{t('ui.reports')}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {cards.map((c) => (
            <div key={c.title} className="panel p-4">
              <h2 className="mb-2">{c.title}</h2>
              {c.links.map(([key, href]) => <Link key={key} href={href!} className="block py-1 text-neutral-700 hover:text-neutral-900 hover:underline">{t(`nav.${key}`)}</Link>)}
            </div>
          ))}
        </div>
      </section>
    </Page>
  );
}
