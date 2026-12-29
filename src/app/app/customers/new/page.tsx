import { getTranslations } from 'next-intl/server';
import { saveCustomer } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { CustomerFields } from '../customer-fields';

export default async function NewCustomer() {
  const [t, { can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('customer.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormPage isNew crumbs={[{ label: t('nav.selling') }, { label: t('nav.customers'), href: '/app/customers' }, { label: t('ui.newCustomer') }]} title={t('ui.newCustomer')} action={saveCustomer}><CustomerFields /></FormPage>;
}
