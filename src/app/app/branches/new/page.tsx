import { getTranslations } from 'next-intl/server';
import { saveBranch } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { BranchFields } from '../branch-fields';

export default async function NewBranch() {
  const [t, { can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('branch.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormPage isNew crumbs={[{ label: t('nav.setup') }, { label: t('nav.branches'), href: '/app/branches' }, { label: t('ui.newBranch') }]} title={t('ui.newBranch')} action={saveBranch}><BranchFields /></FormPage>;
}
