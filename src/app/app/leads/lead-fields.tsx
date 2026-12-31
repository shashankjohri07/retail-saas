import { getTranslations } from 'next-intl/server';
import { Section } from '@/components/form-page';
import { Select } from '@/components/select';
import { LEAD_SOURCES, LEAD_STATUSES } from '@/modules/crm';

type Lead = { id: string; name: string; company: string | null; phone: string | null; email: string | null; address: string | null; notes: string | null; source: string; status: string };

export async function LeadFields({ lead }: { lead?: Lead }) {
  const t = await getTranslations();
  return (
    <Section>
      {lead && <input type="hidden" name="id" value={lead.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t('crm.leadName')}<input className="input" name="name" required maxLength={120} defaultValue={lead?.name} /></label>
        <label>{t('crm.company')}<input className="input" name="company" maxLength={120} defaultValue={lead?.company ?? ''} /></label>
        <label>{t('fields.phone')}<input className="input" name="phone" type="tel" maxLength={30} defaultValue={lead?.phone ?? ''} /></label>
        <label>{t('auth.email')}<input className="input" name="email" type="email" defaultValue={lead?.email ?? ''} /></label>
        <label>{t('crm.source')}
          <Select name="source" value={lead?.source ?? 'walk_in'} options={LEAD_SOURCES.map((v) => ({ value: v, label: t(`crm.sources.${v}`) }))} />
        </label>
        {lead?.status !== 'converted' && (
          <label>{t('crm.stage')}
            <Select name="status" value={lead?.status ?? 'new'} options={LEAD_STATUSES.map((v) => ({ value: v, label: t(`crm.status.${v}`) }))} />
          </label>
        )}
        <label className="sm:col-span-2">{t('fields.address')}<input className="input" name="address" maxLength={300} defaultValue={lead?.address ?? ''} /></label>
        <label className="sm:col-span-2">{t('fields.notes')}<textarea className="input !h-20 py-1.5" name="notes" maxLength={1000} defaultValue={lead?.notes ?? ''} /></label>
      </div>
    </Section>
  );
}
