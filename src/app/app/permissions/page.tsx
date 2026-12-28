import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listRoles } from '@/modules/platform';
import { PermissionManager } from './manager';

export default async function Permissions() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('role.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const roles = (await listRoles(caller)).filter((r) => !r.isOwner).map(({ id, name, permissions }) => ({ id, name, permissions }));
  return (
    <Page crumbs={[{ label: t('nav.roles'), href: '/app/roles' }, { label: t('ui.permissionManager') }]} title={t('ui.permissionManager')}
      actions={can('role.create') && <Link className="btn" href="/app/roles/new">+ {t('ui.newRole')}</Link>}>
      <p className="text-neutral-500">{t('ui.permissionHelp')} {t('roles.ownerNote')}</p>
      <PermissionManager roles={roles} readOnly={!can('role.write')} />
    </Page>
  );
}
