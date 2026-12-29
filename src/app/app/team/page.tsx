import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { revokeInvitation } from '@/app/actions';
import { ConfirmButton } from '@/components/actions-menu';
import { ListView, type Row } from '@/components/list-view';
import { Avatar, Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listInvitations, listMembers } from '@/modules/platform';

export default async function Team() {
  const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('user.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const [members, pending] = await Promise.all([listMembers(caller), listInvitations(caller)]);
  const people: Row[] = members.map((m) => {
    const active = m.status === 'active';
    const status = t(active ? 'platform.active' : 'team.blocked');
    return {
      key: m.id,
      href: can('user.write') ? `/app/team/${m.id}` : undefined,
      cells: [
        { text: m.name, node: <span className="flex items-center gap-2"><Avatar name={m.name} />{m.name}</span> },
        { text: status, node: <Indicator tone={active ? 'green' : 'red'}>{status}</Indicator> }, { text: m.email }, { text: m.roleName },
      ],
    };
  });
  const invited: Row[] = pending.map((i) => ({
    key: i.id,
    cells: [
      { text: i.email }, { text: t('team.invited'), node: <span title={`${t('fields.expires')} ${date.format(i.expiresAt)}`}><Indicator tone="orange">{t('team.invited')}</Indicator></span> },
      { text: i.email }, { text: i.roleName },
    ],
    action: can('user.create') && <ConfirmButton item={{ label: t('actions.revoke'), danger: true, confirm: t('confirm.revoke', { name: i.email }), action: revokeInvitation, fields: { id: i.id } }} />,
  }));
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.team') }]} title={t('nav.team')} actions={can('user.create') && <Link className="btn" href="/app/team/new">+ {t('actions.inviteNew')}</Link>}>
      <ListView filterBy={1} columns={[t('fields.name'), t('fields.status'), t('auth.email'), t('fields.role')]} rows={[...people, ...invited]} />
    </Page>
  );
}
