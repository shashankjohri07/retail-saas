import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { listExpenses } from '@/modules/accounts/expenses';

export default async function Expenses() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('expense.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listExpenses(caller);
  const money = moneyFormat(business.currency, business.locale);
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: business.timezone }).format(new Date()).slice(0, 7);
  const thisMonth = rows.filter((r) => r.status === 'submitted' && r.spentOn.startsWith(month)).reduce((s, r) => s + r.amount, 0);
  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('nav.expenses') }]} title={t('nav.expenses')}
      actions={can('expense.create') && <Link className="btn" href="/app/expenses/new">+ {t('expenses.new')}</Link>}>
      <div className="panel max-w-xs p-4"><p className="text-xs text-neutral-500">{t('expenses.thisMonth')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{money(thisMonth)}</p></div>
      <ListView add={can('expense.create') ? { label: t('expenses.new'), href: '/app/expenses/new' } : undefined}
        filterBy={2}
        columns={[t('payments.number'), t('fields.status'), t('expenses.category'), t('expenses.paidTo'), t('payments.date'), t('payments.amount')]}
        rows={rows.map((r) => {
          const status = t(`billing.status.${r.status}`);
          return {
            key: r.id, href: `/app/expenses/${r.id}`,
            cells: [
              { text: r.number },
              { text: status, node: <Indicator tone={statusTone(r.status)}>{status}</Indicator> },
              { text: r.category },
              { text: r.paidTo ?? '' },
              { text: dayFormat(business.locale)(r.spentOn), sort: r.spentOn },
              { text: money(r.amount), sort: String(r.amount), align: 'end' as const },
            ],
          };
        })}
      />
    </Page>
  );
}
