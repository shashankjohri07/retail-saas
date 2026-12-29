import { useTranslations } from 'next-intl';
import { Hint, Section } from '@/components/form-page';

export function BranchFields({ branch }: { branch?: { id: string; name: string; type: string } }) {
  const t = useTranslations();
  const f = useTranslations('fields');
  return (
    <Section>
      {branch && <input type="hidden" name="id" value={branch.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{f('name')}<input className="input" name="name" required maxLength={80} defaultValue={branch?.name} /><Hint>{t('hints.branchName')}</Hint></label>
        <label>{f('type')}
          <select className="input" name="type" defaultValue={branch?.type}><option value="store">{f('store')}</option><option value="warehouse">{f('warehouse')}</option></select>
          <Hint>{t('hints.branchType')}</Hint>
        </label>
      </div>
    </Section>
  );
}
