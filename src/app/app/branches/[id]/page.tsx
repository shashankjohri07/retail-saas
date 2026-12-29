import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { archiveBranch, saveBranch } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Activity } from '@/components/activity';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { listBranches } from '@/modules/platform';
import { BranchFields } from '../branch-fields';

export default async function Branch({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('branch.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const branch = (await listBranches(caller)).find((b) => b.id === id);
  if (!branch) notFound();
  const manage = can('branch.write');
  const archived = !!branch.archivedAt;
  return (
    <FormPage crumbs={[{ label: t('nav.setup') }, { label: t('nav.branches'), href: '/app/branches' }, { label: branch.name }]} title={branch.name} action={saveBranch} readOnly={!manage}
      status={archived ? { tone: 'gray', label: t('ui.archived') } : { tone: 'green', label: t('platform.active') }}
      menu={manage && <ActionsMenu items={[{
        label: t(archived ? 'actions.restore' : 'actions.archive'), confirm: t(archived ? 'confirm.restore' : 'confirm.archive', { name: branch.name }),
        action: archiveBranch, fields: { id, archived: String(!archived) },
      }]} />}
      after={<Activity entityType="branch" entityId={id} />}>
      <BranchFields branch={branch} />
    </FormPage>
  );
}
