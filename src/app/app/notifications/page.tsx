import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { markNotificationsRead } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listNotifications } from '@/modules/platform';

type Search = { filter?: string };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [t, { caller, date }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  const unreadOnly = sp.filter === 'unread';
  const rows = await listNotifications(caller.userId, caller.businessId, { limit: 200, unread: unreadOnly });
  return (
    <Page crumbs={[{ label: t('nav.home'), href: '/app' }, { label: t('notifications.title') }]}
      title={t('notifications.title')}
      actions={rows.some((r) => !r.readAt) ? (
        <ActionForm action={markNotificationsRead} className="">
          <input type="hidden" name="ids" value="all" />
          <Submit className="btn-quiet">{t('notifications.markAllRead')}</Submit>
        </ActionForm>
      ) : null}>
      <div className="flex gap-2">
        <Link href="/app/notifications" className={`btn-quiet ${!unreadOnly ? 'bg-neutral-200' : ''}`}>{t('notifications.all')}</Link>
        <Link href="/app/notifications?filter=unread" className={`btn-quiet ${unreadOnly ? 'bg-neutral-200' : ''}`}>{t('notifications.unread')}</Link>
      </div>
      <ul className="panel divide-y divide-neutral-200">
        {rows.map((n) => (
          <li key={n.id} className={`flex items-center gap-3 px-4 py-2 ${n.readAt ? '' : 'bg-neutral-50'}`}>
            <span className={`size-1.5 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-blue-500'}`} />
            <div className="min-w-0 flex-1">
              {n.link ? (
                <Link href={n.link} className="font-medium text-neutral-900 hover:underline">{n.message}</Link>
              ) : (
                <span className="font-medium text-neutral-900">{n.message}</span>
              )}
              <p className="text-xs text-neutral-500">{date.format(n.createdAt)}</p>
            </div>
          </li>
        ))}
        {!rows.length && <li className="px-4 py-6 text-center text-neutral-500">{t('notifications.empty')}</li>}
      </ul>
    </Page>
  );
}
