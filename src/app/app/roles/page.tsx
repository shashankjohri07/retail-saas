import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listRoles, PERMISSIONS } from '@/modules/platform';

export default async function Roles() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('role.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listRoles(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.roles') }]} title={t('nav.roles')} actions={can('role.create') && <Link className="btn" href="/app/roles/new">+ {t('ui.newRole')}</Link>}>
      <ListView
        columns={[t('fields.role'), t('ui.permissionCount')]}
        rows={rows.map((r) => ({
          key: r.id,
          href: r.isOwner ? undefined : `/app/roles/${r.id}`,
          cells: [{ text: r.name }, { text: r.isOwner ? t('ui.everything') : t('ui.permissionsOf', { count: r.permissions.length, total: PERMISSIONS.length }) }],
        }))}
      />
      <p className="text-neutral-500">{t('roles.ownerNote')}</p>
    </Page>
  );
}
