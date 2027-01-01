import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteCustomer, saveCustomer, setCustomerDisabled } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Connections } from '@/components/connections';
import { CustomerProfilePanel } from '@/components/customer-profile';
import { Khata } from '@/components/khata';
import { Page } from '@/components/page';
import { RecordTabs } from '@/components/record-tabs';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { getCustomer } from '@/modules/selling';
import { CustomerFields } from '../customer-fields';

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [t, { caller, can }, { id }, { tab }] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('customer.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const customer = await getCustomer(caller, id);
  if (!customer) notFound();
  const { name, disabled } = customer;
  const base = `/app/customers/${id}`;
  if (tab === 'connections') {
    return (
      <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.customers'), href: '/app/customers' }, { label: name }]} title={name}>
        <RecordTabs base={base} active="connections" />
        <Connections root="customer" id={id} />
      </Page>
    );
  }
  return (
    <FormPage crumbs={[{ label: t('nav.selling') }, { label: t('nav.customers'), href: '/app/customers' }, { label: name }]} title={name} action={saveCustomer} readOnly={!can('customer.write')}
      status={disabled ? { tone: 'gray', label: t('ui.disabled') } : { tone: 'green', label: t('ui.enabled') }}
      menu={<ActionsMenu items={[
        ...(can('customer.write') ? [{ label: t(disabled ? 'actions.enable' : 'actions.disable'), confirm: t(disabled ? 'confirm.enableCustomer' : 'confirm.disableCustomer', { name }), action: setCustomerDisabled, fields: { id, disabled: String(!disabled) } }] : []),
        ...(can('customer.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteCustomer', { name }), action: deleteCustomer, fields: { id } }] : []),
      ]} />}
      sidebar={<RecordSidebar entityType="customer" entityId={id} />}
      before={<><Khata customerId={id} /><CustomerProfilePanel customerId={id} /></>}
      after={<><RecordTabs base={base} active="details" /><Timeline entityType="customer" entityId={id} /></>}>
      <CustomerFields customer={customer} />
    </FormPage>
  );
}
