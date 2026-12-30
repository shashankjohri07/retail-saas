import { useTranslations } from 'next-intl';
import { Hint, Section } from '@/components/form-page';
import { Select } from '@/components/select';

type Customer = { id: string; name: string; type: string; phone: string | null; email: string | null; taxId: string | null; address: string | null; notes: string | null };

export function CustomerFields({ customer: c }: { customer?: Customer }) {
  const t = useTranslations();
  return (
    <>
      {c && <input type="hidden" name="id" value={c.id} />}
      <Section title={t('ui.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('fields.customerName')}<input className="input" name="name" required maxLength={120} defaultValue={c?.name} /><Hint>{t('hints.customerName')}</Hint></label>
          <label>{t('fields.type')}
            <Select name="type" value={c?.type ?? 'individual'} options={[{ value: 'individual', label: t('fields.individual') }, { value: 'company', label: t('fields.company') }]} />
            <Hint>{t('hints.customerType')}</Hint>
          </label>
        </div>
      </Section>
      <Section title={t('ui.contact')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('fields.phone')}<input className="input" name="phone" type="tel" maxLength={30} defaultValue={c?.phone ?? ''} /><Hint>{t('hints.customerPhone')}</Hint></label>
          <label>{t('auth.email')}<input className="input" name="email" type="email" defaultValue={c?.email ?? ''} /><Hint>{t('hints.customerEmail')}</Hint></label>
          <label className="sm:col-span-2">{t('fields.address')}<input className="input" name="address" maxLength={300} defaultValue={c?.address ?? ''} /><Hint>{t('hints.customerAddress')}</Hint></label>
        </div>
      </Section>
      <Section title={t('ui.more_info')}>
        <label className="max-w-sm">{t('fields.taxId')}<input className="input" name="taxId" maxLength={40} defaultValue={c?.taxId ?? ''} /><Hint>{t('hints.customerTaxId')}</Hint></label>
        <label>{t('fields.notes')}<textarea className="input !h-20 py-1.5" name="notes" maxLength={1000} defaultValue={c?.notes ?? ''} /><Hint>{t('hints.customerNotes')}</Hint></label>
      </Section>
    </>
  );
}
