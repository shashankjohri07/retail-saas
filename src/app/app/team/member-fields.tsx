import { useTranslations } from 'next-intl';
import { Section } from '@/components/form-page';

type Option = { id: string; name: string };

export function MemberFields({ roles, branches, roleId, branchIds = [] }: {
  roles: Option[]; branches: Option[]; roleId?: string; branchIds?: string[];
}) {
  const t = useTranslations();
  return (
    <Section title={t('ui.access')}>
      <label className="max-w-sm">{t('fields.role')}
        <select className="input" name="roleId" defaultValue={roleId ?? roles.find((r) => r.name === 'Cashier')?.id}>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      {branches.length > 0 && (
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs text-neutral-500">{t('fields.branches')}. {t('fields.allBranches')}</legend>
          {branches.map((b) => <label key={b.id} className="check"><input type="checkbox" name="branchIds" value={b.id} defaultChecked={branchIds.includes(b.id)} />{b.name}</label>)}
        </fieldset>
      )}
    </Section>
  );
}
