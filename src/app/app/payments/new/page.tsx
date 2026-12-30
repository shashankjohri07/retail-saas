import { getTranslations } from 'next-intl/server';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { billingBranches, customerCatalog } from '@/modules/selling';
import { PaymentForm } from '../payment-form';

export default async function NewPayment() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const [branches, customers] = await Promise.all([billingBranches(caller), customerCatalog(caller)]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <PaymentForm key={id} isNew
      payment={{ id, number: null, status: 'draft', branchId: branches[0]!.id, party: null, mode: 'cash', reference: '', receivedAt: today, amount: 0, notes: '', allocations: [] }}
      branches={branches} currency={business.currency} locale={business.locale}
      canSubmit={can('payment.submit')}
      customerCatalog={customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null }))} />
  );
}
