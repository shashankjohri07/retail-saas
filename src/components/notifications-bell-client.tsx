'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { markNotificationsRead } from '@/app/actions';
import { useDismiss } from './actions-menu';

export type BellItem = { id: string; message: string; link: string | null; createdAt: string; read: boolean };

export function NotificationsBellClient({ unread, items }: { unread: number; items: BellItem[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [, start] = useTransition();
  const box = useDismiss(() => setOpen(false));

  // When the dropdown opens, mark everything we're showing as read.
  useEffect(() => {
    if (!open) return;
    const unreadIds = items.filter((i) => !i.read).map((i) => i.id);
    if (!unreadIds.length) return;
    const fd = new FormData();
    fd.set('ids', unreadIds.join(','));
    start(async () => { await markNotificationsRead({ ok: false }, fd); router.refresh(); });
  }, [open, items, router]);

  return (
    <div className="relative" ref={box}>
      <button type="button" className="relative grid size-7 place-items-center rounded-lg hover:bg-neutral-100"
        aria-label={t('notifications.title')} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bell size={15} />
        {unread > 0 && (
          <span className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-medium text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="menu w-80 !end-0">
          <div className="flex items-center justify-between border-b border-neutral-100 px-2 pt-1 pb-2">
            <p className="font-medium text-neutral-900">{t('notifications.title')}</p>
            <Link href="/app/notifications" className="text-xs text-neutral-500 hover:text-neutral-900"
              onClick={() => setOpen(false)}>{t('notifications.all')}</Link>
          </div>
          <div className="mt-1 max-h-96 overflow-y-auto">
            {items.map((i) => (
              <Link key={i.id} href={i.link ?? '/app/notifications'}
                className={`menu-item flex-col !items-start gap-0 ${i.read ? '' : 'bg-neutral-50'}`}
                onClick={() => setOpen(false)}>
                <span className="text-neutral-900">{i.message}</span>
                <span className="text-xs text-neutral-500">{i.createdAt}</span>
              </Link>
            ))}
            {!items.length && <p className="px-2 py-3 text-center text-neutral-500">{t('notifications.empty')}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
