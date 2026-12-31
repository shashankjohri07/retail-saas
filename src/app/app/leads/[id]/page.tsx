import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteLead, saveLead } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Connections } from '@/components/connections';
import { CreateMenu } from '@/components/create-menu';
import { FormPage } from '@/components/form-page';
import { Indicator, Page } from '@/components/page';
import { RecordSidebar } from '@/components/record-sidebar';
import { RecordTabs } from '@/components/record-tabs';
import { Timeline } from '@/components/timeline';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { getLead } from '@/modules/crm';
import { LeadFields } from '../lead-fields';

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [t, { caller, can }, { id }, { tab }] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('lead.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const lead = await getLead(caller, id);
  if (!lead) notFound();
  const crumbs = [{ label: t('nav.crm') }, { label: t('nav.leads'), href: '/app/leads' }, { label: lead.name }];
  const status = { tone: statusTone(lead.status), label: t(`crm.status.${lead.status}`) };
  const base = `/app/leads/${id}`;
  const converted = !!lead.customerId;
  // Converting needs a lead edit, plus the right to add a customer the first time.
  const canConvert = can('lead.write') && (converted || can('customer.create'));
  const create = <CreateMenu from="lead" id={id} options={[
    ...(canConvert ? [{ to: 'customer' as const, label: t(converted ? 'crm.customer' : 'crm.convert') }] : []),
    ...(can('quotation.create') ? [{ to: 'quotation' as const, label: t('crm.quotation') }] : []),
    ...(canConvert && can('sales_order.create') ? [{ to: 'order' as const, label: t('crm.order') }] : []),
    ...(canConvert && can('invoice.create') ? [{ to: 'invoice' as const, label: t('crm.invoice') }] : []),
  ]} />;
  if (tab === 'connections') {
    return (
      <Page crumbs={crumbs} title={lead.name} indicator={<Indicator tone={status.tone}>{status.label}</Indicator>} actions={create}>
        <RecordTabs base={base} active="connections" />
        <Connections root="lead" id={id} />
      </Page>
    );
  }
  return (
    <FormPage crumbs={crumbs} title={lead.name} action={saveLead} readOnly={!can('lead.write')} status={status}
      menu={<>{create}<ActionsMenu items={can('lead.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('crm.confirmDeleteLead', { name: lead.name }), action: deleteLead, fields: { id } }] : []} /></>}
      sidebar={<RecordSidebar entityType="lead" entityId={id} />}
      after={<><RecordTabs base={base} active="details" /><Timeline entityType="lead" entityId={id} /></>}>
      <LeadFields lead={lead} />
    </FormPage>
  );
}
