import { pageContext } from '@/lib/page';
import { listNotifications, unreadCount } from '@/modules/platform';
import { NotificationsBellClient, type BellItem } from './notifications-bell-client';

/** Bell + dropdown for the top header. All data is fetched server-side. */
export async function NotificationsBell() {
  try {
    const { caller, date } = await pageContext();
    const [unread, recent] = await Promise.all([
      unreadCount(caller.userId, caller.businessId).catch(() => 0),
      listNotifications(caller.userId, caller.businessId, { limit: 10 }).catch(() => []),
    ]);
    const items: BellItem[] = recent.map((n) => ({
      id: n.id, message: n.message, link: n.link, read: n.readAt !== null,
      createdAt: date.format(n.createdAt),
    }));
    return <NotificationsBellClient unread={unread} items={items} />;
  } catch {
    return null;
  }
}
