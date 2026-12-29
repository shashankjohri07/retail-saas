import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { updateMember } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Activity } from '@/components/activity';
import { FormPage, Section } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { listAssignableRoles, listBranches, listMembers } from '@/modules/platform';
import { MemberFields } from '../member-fields';

export default async function Member({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('user.read') || !can('user.write')) return <p className="pt-6">{t('noAccess')}</p>;
  const [members, roles, branches] = await Promise.all([listMembers(caller), listAssignableRoles(caller), can('branch.read') ? listBranches(caller) : []]);
  const m = members.find((x) => x.id === id);
  if (!m) notFound();
  const blocked = m.status === 'blocked';
  return (
    <FormPage crumbs={[{ label: t('nav.setup') }, { label: t('nav.team'), href: '/app/team' }, { label: m.name }]} title={m.name} action={updateMember}
      status={blocked ? { tone: 'red', label: t('team.blocked') } : { tone: 'green', label: t('platform.active') }}
      menu={<ActionsMenu items={[
        { label: t(blocked ? 'actions.unblock' : 'actions.block'), confirm: t(blocked ? 'confirm.unblock' : 'confirm.block', { name: m.name }), action: updateMember, fields: { id, status: blocked ? 'active' : 'blocked' } },
        ...(can('user.delete') ? [{ label: t('actions.remove'), danger: true, confirm: t('confirm.remove', { name: m.name }), action: updateMember, fields: { id, status: 'removed' } }] : []),
      ]} />}
      after={<Activity entityType="user" entityId={m.userId} />}>
      <input type="hidden" name="id" value={m.id} />
      <Section title={t('ui.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('fields.name')}<input className="input" value={m.name} readOnly /></label>
          <label>{t('auth.email')}<input className="input" value={m.email} readOnly /></label>
        </div>
      </Section>
      <MemberFields roles={roles} branches={branches} roleId={m.roleId} branchIds={m.branchIds} />
    </FormPage>
  );
}
