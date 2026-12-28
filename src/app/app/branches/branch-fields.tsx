import { useTranslations } from 'next-intl';
import { Section } from '@/components/form-page';

export function BranchFields({ branch }: { branch?: { id: string; name: string; type: string } }) {
  const t = useTranslations('fields');
  return (
    <Section>
      {branch && <input type="hidden" name="id" value={branch.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t('name')}<input className="input" name="name" required maxLength={80} defaultValue={branch?.name} /></label>
        <label>{t('type')}
          <select className="input" name="type" defaultValue={branch?.type}><option value="store">{t('store')}</option><option value="warehouse">{t('warehouse')}</option></select>
        </label>
      </div>
    </Section>
  );
}
