import { getTranslations } from 'next-intl/server';
import { saveExpense } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { expenseBranches, expenseCategories } from '@/modules/accounts/expenses';
import { ExpenseFields } from '../expense-fields';

export default async function NewExpense() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('expense.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const [categories, branches] = await Promise.all([expenseCategories(caller), expenseBranches(caller)]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: business.timezone }).format(new Date());
  return (
    <FormPage isNew crumbs={[{ label: t('nav.accounts') }, { label: t('nav.expenses'), href: '/app/expenses' }, { label: t('expenses.new') }]} title={t('expenses.new')} action={saveExpense}>
      <ExpenseFields id={id} today={today} categories={categories} branches={branches} />
    </FormPage>
  );
}
