import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { billingBranches, searchCustomers } from '@/modules/selling';
import { posCatalog as posCatalogFn } from '@/modules/stock';
import { PosScreen } from './pos-screen';

export default async function PosPage() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.create') || !can('invoice.submit')) return <p className="pt-6">{t('noAccess')}</p>;
  const [catalog, branches] = await Promise.all([posCatalogFn(caller), billingBranches(caller)]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  void searchCustomers; // keep lint happy if we add customer search later
  return <PosScreen catalog={catalog} branches={branches} currency={business.currency} locale={business.locale} canReceive={can('payment.create') && can('payment.submit')} />;
}
