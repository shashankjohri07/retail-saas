import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { SegmentBadge, Stat } from '@/components/insights';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { dayFormat } from '@/lib/day';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { customerProfiles, type Segment } from '@/modules/reports';

const SEGMENTS: Segment[] = ['regular', 'new', 'occasional', 'lapsed'];

export default async function CustomerProfilesReport({ searchParams }: { searchParams: Promise<{ segment?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('invoice.read') || !can('customer.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const all = await customerProfiles(caller, business.timezone);
  const only = SEGMENTS.find((s) => s === sp.segment);
  const rows = only ? all.filter((r) => r.segment === only) : all;
  const money = moneyFormat(business.currency, business.locale);
  const day = dayFormat(business.locale);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.customerInsights') }]} title={t('reports.customerInsights')}>
      {!all.length ? <p className="py-16 text-center text-neutral-500">{t('reports.noProfiles')}</p> : (
        <>
          <p className="text-xs text-neutral-500">{t('reports.segmentHelp')}</p>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {SEGMENTS.map((s) => {
              const group = all.filter((r) => r.segment === s);
              return (
                <Link key={s} href={s === only ? '/app/reports/customers' : `/app/reports/customers?segment=${s}`} aria-current={s === only ? 'page' : undefined} className={s === only ? 'rounded-lg ring-2 ring-neutral-900' : ''}>
                  <Stat label={t(`reports.segments.${s}`)} value={group.length} note={money(group.reduce((sum, r) => sum + r.spent, 0))} />
                </Link>
              );
            })}
          </div>
          <ListView
            columns={[t('reports.customers'), t('reports.segment'), t('reports.bills'), t('reports.spent'), t('reports.averageBill'), t('reports.lastBought')]}
            rows={rows.map((r) => ({
              key: r.id, href: `/app/customers/${r.id}`,
              cells: [
                { text: r.name, node: <>{r.name}{r.phone && <span className="ms-2 font-normal text-neutral-500">{r.phone}</span>}</> },
                { text: t(`reports.segments.${r.segment}`), node: <SegmentBadge segment={r.segment} label={t(`reports.segments.${r.segment}`)} /> },
                { text: String(r.bills), align: 'end' as const },
                { text: money(r.spent), sort: String(r.spent), align: 'end' as const },
                { text: money(r.averageBill), sort: String(r.averageBill), align: 'end' as const },
                { text: day(r.lastDay), sort: r.lastDay, align: 'end' as const },
              ],
            }))}
          />
        </>
      )}
    </Page>
  );
}
