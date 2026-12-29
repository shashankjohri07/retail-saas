import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { saveSupplier } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { SupplierFields } from '../supplier-fields';

export default async function NewSupplier() {
  const [t, { can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('supplier.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return (
    <FormPage isNew crumbs={[{ label: t('nav.buying') }, { label: t('nav.suppliers'), href: '/app/suppliers' }, { label: t('ui.newSupplier') }]} title={t('ui.newSupplier')} action={saveSupplier}>
      <SupplierFields />
    </FormPage>
  );
}
