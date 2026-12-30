import { useTranslations } from 'next-intl';
import { Hint, Section } from '@/components/form-page';
import { Select } from '@/components/select';

type Supplier = { id: string; name: string; type: string; phone: string | null; email: string | null; taxId: string | null; address: string | null; notes: string | null };

export function SupplierFields({ supplier: s }: { supplier?: Supplier }) {
  const t = useTranslations();
  return (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <Section title={t('ui.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('fields.supplierName')}<input className="input" name="name" required maxLength={120} defaultValue={s?.name} /><Hint>{t('hints.supplierName')}</Hint></label>
          <label>{t('fields.type')}
            <Select name="type" value={s?.type ?? 'company'} options={[{ value: 'company', label: t('fields.company') }, { value: 'individual', label: t('fields.individual') }]} />
            <Hint>{t('hints.supplierType')}</Hint>
          </label>
        </div>
      </Section>
      <Section title={t('ui.contact')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('fields.phone')}<input className="input" name="phone" type="tel" maxLength={30} defaultValue={s?.phone ?? ''} /><Hint>{t('hints.supplierPhone')}</Hint></label>
          <label>{t('auth.email')}<input className="input" name="email" type="email" defaultValue={s?.email ?? ''} /><Hint>{t('hints.supplierEmail')}</Hint></label>
          <label className="sm:col-span-2">{t('fields.address')}<input className="input" name="address" maxLength={300} defaultValue={s?.address ?? ''} /><Hint>{t('hints.supplierAddress')}</Hint></label>
        </div>
      </Section>
      <Section title={t('ui.more_info')}>
        <label className="max-w-sm">{t('fields.taxId')}<input className="input" name="taxId" maxLength={40} defaultValue={s?.taxId ?? ''} /><Hint>{t('hints.supplierTaxId')}</Hint></label>
        <label>{t('fields.notes')}<textarea className="input !h-20 py-1.5" name="notes" maxLength={1000} defaultValue={s?.notes ?? ''} /><Hint>{t('hints.supplierNotes')}</Hint></label>
      </Section>
    </>
  );
}
