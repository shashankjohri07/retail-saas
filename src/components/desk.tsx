import { getTranslations } from 'next-intl/server';
import { NotificationsBell } from '@/components/notifications-bell';
import { Shell, type NavGroup } from '@/components/shell';
import { AppError } from '@/lib/errors';
import { pageContext } from '@/lib/page';
import { myBusinesses, requireUser } from '@/lib/session';

/** Navbar and sidebar for every signed-in page. Business pages are replaced by the reason when access is refused. */
export async function Desk({ needsBusiness, children }: { needsBusiness?: boolean; children: React.ReactNode }) {
  const user = await requireUser();
  const [t, mine] = await Promise.all([getTranslations(), myBusinesses(user.id)]);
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
    const link = (key: 'team' | 'roles' | 'permissions' | 'branches' | 'settings' | 'audit' | 'customers' | 'billing' | 'items' | 'suppliers' | 'receipts' | 'sales' | 'purchases' | 'lowStock' | 'payments' | 'outstanding' | 'returns' | 'chartOfAccounts' | 'trialBalance' | 'profitLoss' | 'balanceSheet' | 'approvals' | 'gstr1' | 'gstr3b' | 'pos' | 'leads' | 'quotations' | 'salesOrders' | 'expenses' | 'payables' | 'ageing' | 'deadStock' | 'customerInsights' | 'trends', label: string, show: boolean, path = `/app/${key}`) => (show ? [{ key: key as never, label, href: path }] : []);
    groups.push(
      { title: t('nav.modules'), items: [{ key: 'home', label: t('nav.home'), href: '/app' }] },
      ...(modules.crm ? [{ title: t('nav.crm'), items: [...link('leads', t('nav.leads'), can('lead.read')), ...link('quotations', t('nav.quotations'), can('quotation.read')), ...link('salesOrders', t('nav.salesOrders'), can('sales_order.read'), '/app/sales-orders')] }] : []),
      { title: t('nav.selling'), items: [...link('pos', t('nav.pos'), can('invoice.create') && can('invoice.submit')), ...link('billing', t('nav.billing'), can('invoice.read')), ...link('approvals', t('nav.approvals'), can('invoice.read')), ...link('returns', t('nav.returns'), can('invoice.return')), ...link('payments', t('nav.payments'), can('payment.read')), ...link('outstanding', t('nav.khata'), can('payment.read'), '/app/reports/outstanding'), ...link('customers', t('nav.customers'), can('customer.read'))] },
      ...(modules.buying ? [{ title: t('nav.buying'), items: [...link('receipts', t('nav.receipts'), can('receipt.read')), ...link('suppliers', t('nav.suppliers'), can('supplier.read'))] }] : []),
      { title: t('nav.stock'), items: link('items', t('nav.items'), can('item.read')) },
      { title: t('nav.reports'), folded: true, items: [
        ...link('sales', t('reports.sales'), can('invoice.read'), '/app/reports/sales'),
        ...link('trends', t('reports.trends'), can('invoice.read'), '/app/reports/trends'),
        ...link('customerInsights', t('reports.customerInsights'), can('invoice.read') && can('customer.read'), '/app/reports/customers'),
        ...link('ageing', t('reports.ageing'), can('stock.read'), '/app/reports/ageing'),
        ...link('deadStock', t('reports.deadStock'), can('stock.read'), '/app/reports/dead-stock'),
        ...(modules.buying ? link('purchases', t('reports.purchases'), can('receipt.read'), '/app/reports/purchases') : []),
        ...link('lowStock', t('reports.lowStock'), can('item.read'), '/app/reports/low-stock'),
        ...link('payables', t('reports.payables'), modules.buying && can('payment.read') && can('supplier.read'), '/app/reports/payables'),
        ...link('stockValuation' as never, t('reports.stockValuation'), can('stock.read'), '/app/reports/stock-valuation'),
        ...link('stockLedger' as never, t('reports.stockLedger'), can('stock.read'), '/app/reports/stock-ledger'),
      ] },
      ...(can('account.read') || can('expense.read') ? [{ title: t('nav.accounts'), folded: true, items: [
        ...link('expenses', t('nav.expenses'), can('expense.read')),
        ...link('chartOfAccounts', t('accounts.chart'), can('account.read'), '/app/accounts'),
        ...link('trialBalance', t('accounts.trialBalance'), can('account.read'), '/app/accounts/trial-balance'),
        ...link('profitLoss', t('accounts.profitLoss'), can('account.read'), '/app/accounts/profit-loss'),
        ...link('balanceSheet', t('accounts.balanceSheet'), can('account.read'), '/app/accounts/balance-sheet'),
      ] }] : []),
      ...(modules.gst && can('gst.read') ? [{ title: t('nav.gst'), folded: true, items: [
        ...link('gstr1', 'GSTR-1', true, '/app/gst/gstr-1'),
        ...link('gstr3b', 'GSTR-3B', true, '/app/gst/gstr-3b'),
      ] }] : []),
      { title: t('nav.setup'), folded: true, items: [
        ...link('team', t('nav.team'), can('user.read')), ...link('roles', t('nav.roles'), can('role.read')),
        ...link('permissions', t('nav.permissions'), can('role.read')), ...link('branches', t('nav.branches'), can('branch.read')),
        ...link('emailQueue' as never, t('nav.emailQueue'), can('email.read'), '/app/email-queue'),
        ...link('printFormats' as never, t('printFormats.title'), can('print_format.read'), '/app/print-formats'),
        ...link('files' as never, t('files.heading'), can('file.read'), '/app/files'),
        ...link('approvalRules' as never, t('approvals.rules'), can('settings.write'), '/app/approval-rules'),
        ...link('settings', t('nav.settings'), can('settings.read')), ...link('audit', t('nav.audit'), can('audit.read')),
      ] },
    );
    if (can('invoice.create')) extra.push({ label: t('billing.new'), href: '/app/billing/new' });
    if (modules.crm && can('lead.create')) extra.push({ label: t('crm.newLead'), href: '/app/leads/new' });
    if (can('item.create')) extra.push({ label: t('items.new'), href: '/app/items/new' });
    if (can('customer.create')) extra.push({ label: t('ui.newCustomer'), href: '/app/customers/new' });
    if (can('payment.create')) extra.push({ label: t('payments.new'), href: '/app/payments/new' });
    if (modules.buying && can('supplier.create')) extra.push({ label: t('ui.newSupplier'), href: '/app/suppliers/new' });
    if (modules.buying && can('receipt.create')) extra.push({ label: t('receipts.new'), href: '/app/receipts/new' });
    if (modules.buying && can('payment.create') && can('supplier.read')) extra.push({ label: t('payments.paySupplier'), href: '/app/payments/new?type=supplier' });
    if (can('expense.create')) extra.push({ label: t('expenses.new'), href: '/app/expenses/new' });
    if (can('user.read') && can('user.create')) extra.push({ label: t('ui.inviteTitle'), href: '/app/team/new' });
    if (can('role.create')) extra.push({ label: t('ui.newRole'), href: '/app/roles/new' });
    if (can('branch.create')) extra.push({ label: t('ui.newBranch'), href: '/app/branches/new' });
  }
  extra.push({ label: t('nav.myProfile'), href: '/account' });

  return (
    <Shell user={{ name: user.name, email: user.email }} businesses={mine} current={ctx?.business.id} groups={groups.filter((g) => g.items.length)} extra={extra} bell={ctx ? <NotificationsBell /> : null}>
      {needsBusiness && refused ? <p className="py-24 text-center">{refused}</p> : children}
    </Shell>
  );
}
