import { getTranslations } from 'next-intl/server';
import { inviteUser } from '@/app/actions';
import { FormPage, Section } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { listAssignableRoles, listBranches } from '@/modules/platform';
import { MemberFields } from '../member-fields';

export default async function Invite() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('user.read') || !can('user.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const [roles, branches] = await Promise.all([listAssignableRoles(caller), can('branch.read') ? listBranches(caller) : []]);
  return (
    <FormPage crumbs={[{ label: t('nav.setup') }, { label: t('nav.team'), href: '/app/team' }, { label: t('ui.inviteTitle') }]} title={t('ui.inviteTitle')} action={inviteUser} saveLabel={t('actions.invite')}>
      <Section title={t('ui.details')}><label className="max-w-sm">{t('auth.email')}<input className="input" name="email" type="email" required autoFocus /></label></Section>
      <MemberFields roles={roles} branches={branches} />
    </FormPage>
  );
}
