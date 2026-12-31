import { getTranslations } from 'next-intl/server';
import { saveLead } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { LeadFields } from '../lead-fields';

export default async function NewLead() {
  const [t, { can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('lead.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormPage isNew crumbs={[{ label: t('nav.crm') }, { label: t('nav.leads'), href: '/app/leads' }, { label: t('crm.newLead') }]} title={t('crm.newLead')} action={saveLead}><LeadFields /></FormPage>;
}
