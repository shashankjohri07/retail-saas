import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { SegmentBadge } from '@/components/insights';
import { dayFormat } from '@/lib/day';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { customerProfile } from '@/modules/reports';

/** How this customer buys: how much, how often, what. */
export async function CustomerProfilePanel({ customerId }: { customerId: string }) {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.read')) return null;
  const profile = await customerProfile(caller, business.timezone, customerId);
  if (!profile) return null;
  const money = moneyFormat(business.currency, business.locale);
  const day = dayFormat(business.locale);
  const facts = [
    [t('reports.spent'), money(profile.spent)],
    [t('reports.bills'), String(profile.bills)],
    [t('reports.averageBill'), money(profile.averageBill)],
    [t('reports.lastBought'), t('reports.daysAgo', { n: profile.idle })],
    [t('reports.visitGap'), profile.gap === null ? '—' : t('reports.daysN', { n: profile.gap })],
    [t('reports.firstBought'), day(profile.firstDay)],
  ];
  return (
    <section className="panel section" aria-label={t('reports.profile')}>
      <div className="flex items-center gap-2"><h2 className="!text-base">{t('reports.profile')}</h2><SegmentBadge segment={profile.segment} label={t(`reports.segments.${profile.segment}`)} /></div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-neutral-500">{label}</dt><dd className="font-semibold text-neutral-900 tabular-nums">{value}</dd></div>
        ))}
      </dl>
      {profile.items.length > 0 && (
        <div>
          <p className="text-xs text-neutral-500">{t('reports.topBought')}</p>
          <ul className="mt-1 divide-y divide-neutral-100">
            {profile.items.map((i) => (
              <li key={i.itemId} className="flex justify-between gap-3 py-1.5">
                <Link className="link truncate" href={`/app/items/${i.itemId}`}>{i.name}</Link>
                <span className="shrink-0 tabular-nums text-neutral-500">{i.qty} {i.unit} · {money(i.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
