import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { endOtherSessions, switchBusiness } from '@/app/actions';
import { ConfirmButton } from '@/components/actions-menu';
import { Avatar, Indicator, Page } from '@/components/page';
import { requireUser } from '@/lib/session';
import { listMyBusinesses } from '@/modules/platform';

export default async function Account() {
  const user = await requireUser();
  const [t, mine] = await Promise.all([getTranslations(), listMyBusinesses(user.id)]);
  return (
    <Page crumbs={[{ label: t('nav.myProfile') }]} title={t('nav.myProfile')}>
      <div className="panel">
        <div className="section flex items-center gap-4 !space-y-0">
          <Avatar name={user.name} size="size-14 text-lg" />
          <div><p className="text-base font-semibold text-neutral-900">{user.name}</p><p className="text-neutral-500">{user.email}</p></div>
        </div>
        <div className="section">
          <div className="flex items-center justify-between"><h2>{t('account.businesses')}</h2><Link className="btn-quiet" href="/onboarding">+ {t('actions.newBusiness')}</Link></div>
          {mine.map((b) => (
            <form key={b.id} action={switchBusiness} className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-neutral-900">{b.name}{b.status === 'suspended' && <Indicator tone="red">{t('platform.suspended')}</Indicator>}</span>
              <input type="hidden" name="id" value={b.id} /><button className="btn-quiet">{t('actions.switch')}</button>
            </form>
          ))}
        </div>
        <div className="section flex items-center justify-between !space-y-0">
          <h2>{t('account.security')}</h2>
          <ConfirmButton item={{ label: t('actions.endSessions'), confirm: t('confirm.endSessions'), action: endOtherSessions, fields: {} }} />
        </div>
      </div>
    </Page>
  );
}
