import { useTranslations } from 'next-intl';
import { Hint, Section } from '@/components/form-page';
import { Select } from '@/components/select';

export function BranchFields({ branch }: { branch?: { id: string; name: string; type: string } }) {
  const t = useTranslations();
  const f = useTranslations('fields');
  return (
    <Section>
      {branch && <input type="hidden" name="id" value={branch.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{f('name')}<input className="input" name="name" required maxLength={80} defaultValue={branch?.name} /><Hint>{t('hints.branchName')}</Hint></label>
        <label>{f('type')}
          <Select name="type" value={branch?.type ?? 'store'} options={[{ value: 'store', label: f('store') }, { value: 'warehouse', label: f('warehouse') }]} />
          <Hint>{t('hints.branchType')}</Hint>
        </label>
      </div>
    </Section>
  );
}
