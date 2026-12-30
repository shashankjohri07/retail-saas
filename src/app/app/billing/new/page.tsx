import { getTranslations } from 'next-intl/server';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { billingBranches } from '@/modules/selling';
import { BillForm } from '../bill-form';

export default async function NewBill() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const branches = await billingBranches(caller);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  return (
    <BillForm key={id} isNew bill={{ id, number: null, status: 'draft', branchId: branches[0]!.id, customer: null, discountType: 'percent', discountValue: 0, lines: [] }}
      branches={branches} currency={business.currency} locale={business.locale} canSave canCreate canSubmit={can('invoice.submit')}
      allowMultiCurrency={business.allowMultiCurrency} baseCurrency={business.currency} />
  );
}
