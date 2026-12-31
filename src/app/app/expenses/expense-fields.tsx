'use client';

import { useTranslations } from 'next-intl';
import { addExpenseCategory } from '@/app/actions';
import { Hint, Section } from '@/components/form-page';
import { Select } from '@/components/select';

const MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;

export function ExpenseFields({ id, today, categories, branches }: {
  id: string; today: string; categories: { id: string; name: string }[]; branches: { id: string; name: string }[];
}) {
  const t = useTranslations();
  return (
    <>
      <input type="hidden" name="id" value={id} />
      <Section title={t('ui.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('expenses.category')}
            <Select name="accountId" searchable placeholder={t('expenses.pick')} options={categories.map((c) => ({ value: c.id, label: c.name }))}
              createNew={{ label: t('ui.createNewFor', { what: t('expenses.category') }), placeholder: t('ui.name'), create: addExpenseCategory }} />
            <Hint>{t('expenses.hints.category')}</Hint>
          </label>
          <label>{t('payments.amount')}<input className="input" name="amount" inputMode="decimal" required autoFocus /><Hint>{t('expenses.hints.amount')}</Hint></label>
          <label>{t('expenses.spentOn')}<input className="input" type="date" name="spentOn" defaultValue={today} required /></label>
          <label>{t('payments.mode')}<Select name="mode" value="cash" options={MODES.map((m) => ({ value: m, label: t(`payments.modes.${m}`) }))} /><Hint>{t('payments.hints.modeOut')}</Hint></label>
          <label>{t('expenses.paidTo')}<input className="input" name="paidTo" maxLength={120} /></label>
          <label>{t('payments.reference')}<input className="input" name="reference" maxLength={60} /></label>
          <label>{t('fields.branch')}<Select name="branchId" value={branches[0]?.id} options={branches.map((b) => ({ value: b.id, label: b.name }))} /></label>
        </div>
        <label>{t('payments.notes')}<textarea className="input !h-16 py-1.5" name="notes" maxLength={500} /><Hint>{t('expenses.hints.attach')}</Hint></label>
      </Section>
    </>
  );
}
