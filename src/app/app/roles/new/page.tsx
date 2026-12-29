import { getTranslations } from 'next-intl/server';
import { saveRole } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { RoleFields } from '../role-fields';

export default async function NewRole() {
  const [t, { can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('role.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormPage isNew crumbs={[{ label: t('nav.setup') }, { label: t('nav.roles'), href: '/app/roles' }, { label: t('ui.newRole') }]} title={t('ui.newRole')} action={saveRole}><RoleFields /></FormPage>;
}
