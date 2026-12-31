import { dayFormat } from '@/lib/day';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cancelExpense } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Indicator, Page } from '@/components/page';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { getExpense } from '@/modules/accounts/expenses';

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('expense.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const e = await getExpense(caller, id);
  if (!e) notFound();
  const money = moneyFormat(e.currency, (await pageContext()).business.locale);
  const fields = [
    [t('expenses.category'), e.category], [t('payments.amount'), money(e.amount)], [t('expenses.spentOn'), dayFormat((await pageContext()).business.locale)(e.spentOn)],
    [t('payments.mode'), t(`payments.modes.${e.mode}`)], [t('expenses.paidTo'), e.paidTo], [t('payments.reference'), e.reference],
    [t('fields.branch'), e.branch], [t('payments.notes'), e.notes],
  ];
  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('nav.expenses'), href: '/app/expenses' }, { label: e.number }]} title={e.number}
      indicator={<Indicator tone={statusTone(e.status)}>{t(`billing.status.${e.status}`)}</Indicator>}
      sidebar={<RecordSidebar entityType="expense" entityId={id} />}
      actions={e.status === 'submitted' && can('expense.cancel') && <ActionsMenu items={[{ label: t('expenses.cancel'), danger: true, confirm: t('expenses.confirmCancel', { number: e.number }), action: cancelExpense, fields: { id } }]} />}>
      <dl className="panel section grid gap-3 sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-neutral-500">{label}</dt><dd className="text-neutral-900">{value || '—'}</dd></div>
        ))}
      </dl>
      <Timeline entityType="expense" entityId={id} />
    </Page>
  );
}
