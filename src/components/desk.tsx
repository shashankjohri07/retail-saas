import { getTranslations } from 'next-intl/server';
import { Shell, type NavGroup } from '@/components/shell';
import { AppError } from '@/lib/errors';
import { pageContext } from '@/lib/page';
import { requireUser } from '@/lib/session';
import { isPlatformAdmin, listMyBusinesses } from '@/modules/platform';

/** Navbar and sidebar for every signed-in page. Business pages are replaced by the reason when access is refused. */
export async function Desk({ needsBusiness, children }: { needsBusiness?: boolean; children: React.ReactNode }) {
  const user = await requireUser();
  const [t, mine, admin] = await Promise.all([getTranslations(), listMyBusinesses(user.id), isPlatformAdmin(user.id)]);
  let ctx: Awaited<ReturnType<typeof pageContext>> | undefined;
  let refused: string | undefined;
  if (mine.length || needsBusiness) {
    try {
      ctx = await pageContext();
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      refused = t(`errors.${e.code}`);
    }
  }

  const groups: NavGroup[] = [];
  const extra: { label: string; href: string }[] = [];
  if (ctx) {
    const { can, modules } = ctx;
    const link = (key: 'team' | 'roles' | 'permissions' | 'branches' | 'settings' | 'audit' | 'customers' | 'billing' | 'items' | 'suppliers' | 'receipts', show: boolean) => (show ? [{ key, label: t(`nav.${key}`), href: `/app/${key}` }] : []);
    groups.push(
      { title: t('nav.modules'), items: [{ key: 'home', label: t('nav.home'), href: '/app' }, ...(['accounts'] as const).filter((k) => modules[k]).map((key) => ({ key, label: t(`nav.${key}`) }))] },
      { title: t('nav.selling'), items: [...link('billing', can('invoice.read')), ...link('customers', can('customer.read'))] },
      ...(modules.buying ? [{ title: t('nav.buying'), items: [...link('receipts', can('receipt.read')), ...link('suppliers', can('supplier.read'))] }] : []),
      { title: t('nav.stock'), items: link('items', can('item.read')) },
      { title: t('nav.setup'), items: [
        ...link('team', can('user.read')), ...link('roles', can('role.read')), ...link('permissions', can('role.read')), ...link('branches', can('branch.read')),
        ...link('settings', can('settings.read')), ...link('audit', can('audit.read')),
      ] },
    );
    if (can('invoice.create')) extra.push({ label: t('billing.new'), href: '/app/billing/new' });
    if (can('item.create')) extra.push({ label: t('items.new'), href: '/app/items/new' });
    if (can('customer.create')) extra.push({ label: t('ui.newCustomer'), href: '/app/customers/new' });
    if (modules.buying && can('supplier.create')) extra.push({ label: t('ui.newSupplier'), href: '/app/suppliers/new' });
    if (modules.buying && can('receipt.create')) extra.push({ label: t('receipts.new'), href: '/app/receipts/new' });
    if (can('user.read') && can('user.create')) extra.push({ label: t('ui.inviteTitle'), href: '/app/team/new' });
    if (can('role.create')) extra.push({ label: t('ui.newRole'), href: '/app/roles/new' });
    if (can('branch.create')) extra.push({ label: t('ui.newBranch'), href: '/app/branches/new' });
  }
  if (admin) groups.push({ title: t('nav.platform'), items: [{ key: 'businesses', label: t('platform.title'), href: '/platform' }] });
  extra.push({ label: t('nav.myProfile'), href: '/account' });

  return (
    <Shell user={{ name: user.name, email: user.email }} businesses={mine} current={ctx?.business.id} groups={groups.filter((g) => g.items.length)} extra={extra}>
      {needsBusiness && refused ? <p className="py-24 text-center">{refused}</p> : children}
    </Shell>
  );
}
