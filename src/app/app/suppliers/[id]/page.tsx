import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteSupplier, saveSupplier, setSupplierDisabled } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { getSupplier } from '@/modules/buying';
import { SupplierFields } from '../supplier-fields';

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, modules }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!modules.buying) notFound();
  if (!can('supplier.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const supplier = await getSupplier(caller, id);
  if (!supplier) notFound();
  const { name, disabled } = supplier;
  return (
    <FormPage crumbs={[{ label: t('nav.buying') }, { label: t('nav.suppliers'), href: '/app/suppliers' }, { label: name }]} title={name} action={saveSupplier} readOnly={!can('supplier.write')}
      status={disabled ? { tone: 'gray', label: t('ui.disabled') } : { tone: 'green', label: t('ui.enabled') }}
      menu={<>{can('payment.create') && <Link className="btn-quiet" href={`/app/payments/new?type=supplier&party=${id}`}>{t('payments.paySupplier')}</Link>}<ActionsMenu items={[
        ...(can('supplier.write') ? [{ label: t(disabled ? 'actions.enable' : 'actions.disable'), confirm: t(disabled ? 'confirm.enableCustomer' : 'confirm.disableSupplier', { name }), action: setSupplierDisabled, fields: { id, disabled: String(!disabled) } }] : []),
        ...(can('supplier.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteSupplier', { name }), action: deleteSupplier, fields: { id } }] : []),
      ]} /></>}
      sidebar={<RecordSidebar entityType="supplier" entityId={id} />}
      after={<Timeline entityType="supplier" entityId={id} />}>
      <SupplierFields supplier={supplier} />
    </FormPage>
  );
}
