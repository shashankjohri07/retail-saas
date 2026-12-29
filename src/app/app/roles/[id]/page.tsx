import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteRole, saveRole } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Activity } from '@/components/activity';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { listRoles } from '@/modules/platform';
import { RoleFields } from '../role-fields';

export default async function Role({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('role.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const role = (await listRoles(caller)).find((r) => r.id === id && !r.isOwner);
  if (!role) notFound();
  const manage = can('role.write');
  return (
    <FormPage crumbs={[{ label: t('nav.setup') }, { label: t('nav.roles'), href: '/app/roles' }, { label: role.name }]} title={role.name} action={saveRole} readOnly={!manage}
      menu={can('role.delete') && <ActionsMenu items={[{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteRole', { name: role.name }), action: deleteRole, fields: { id } }]} />}
      after={<Activity entityType="role" entityId={id} />}>
      <RoleFields role={role} />
    </FormPage>
  );
}
