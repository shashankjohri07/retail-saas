import { getTranslations } from 'next-intl/server';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { billingBranches, customerCatalog } from '@/modules/selling';
import { posCatalog } from '@/modules/stock';
import { BillForm } from '../bill-form';

export default async function NewBill({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('invoice.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const [branches, customers, items] = await Promise.all([billingBranches(caller), customerCatalog(caller), posCatalog(caller)]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  const chosen = customers.find((c) => c.id === sp.customer);
  return (
    <BillForm key={id} isNew bill={{ id, number: null, status: 'draft', branchId: branches[0]!.id, customer: chosen ? { id: chosen.id, name: chosen.name } : null, discountType: 'percent', discountValue: 0, lines: [] }}
      branches={branches} currency={business.currency} locale={business.locale} canSave canCreate canSubmit={can('invoice.submit')}
      allowMultiCurrency={business.allowMultiCurrency} baseCurrency={business.currency}
      customerCatalog={customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null })) as never}
      itemCatalog={items} />
  );
}
