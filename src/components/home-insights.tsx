import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ageLabels, SegmentBadge } from '@/components/insights';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { change, customerProfiles, deadAmong, stockAge, trends, valueByAge, type Segment } from '@/modules/reports';

const DEAD_DAYS = 90;
const SEGMENTS: Segment[] = ['regular', 'new', 'occasional', 'lapsed'];

function Card({ title, href, more, children }: { title: string; href: string; more: string; children: React.ReactNode }) {
  return (
    <section className="panel p-4" aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="!text-sm text-neutral-700">{title}</h2>
        <Link className="text-xs text-neutral-500 hover:underline" href={href}>{more}</Link>
      </div>
      {children}
    </section>
  );
}

const Row = ({ label, value }: { label: React.ReactNode; value: string }) => (
  <li className="flex items-center justify-between gap-3 py-1 text-xs">
    <span className="min-w-0 truncate text-neutral-700">{label}</span>
    <span className="shrink-0 tabular-nums text-neutral-500">{value}</span>
  </li>
);

const Headline = ({ value, note }: { value: string; note?: string }) => (
  <p className="mb-2">
    <span className="text-lg font-semibold text-neutral-900 tabular-nums">{value}</span>
    {note && <span className="ms-2 text-xs text-neutral-500">{note}</span>}
  </p>
);

const Empty = ({ text }: { text: string }) => <p className="py-6 text-center text-sm text-neutral-400">{text}</p>;

/** Stock ageing, dead stock, customers and the sales trend at a glance, each linking to its report. */
export async function HomeInsights() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  const [stock, customers, trend] = await Promise.all([
    can('stock.read') ? stockAge(caller, business.timezone) : null,
    can('invoice.read') && can('customer.read') ? customerProfiles(caller, business.timezone) : null,
    can('invoice.read') ? trends(caller, business.timezone, false) : null,
  ]);
  if (!stock && !customers && !trend) return null;

  const money = moneyFormat(business.currency, business.locale);
  const more = t('reports.viewAll');
  const dead = stock ? deadAmong(stock, DEAD_DAYS) : [];
  const ages = stock ? valueByAge(stock) : [];
  const oldestTotal = ages.reduce((s, v) => s + v, 0) || 1;
  const highest = Math.max(1, ...(trend?.months.map((m) => m.sales) ?? []));
  const pct = trend ? change(trend.soFar.sales, trend.lastYear.sales) : null;
  const month = new Intl.DateTimeFormat(business.locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {trend && (
        <Card title={t('reports.trends')} href="/app/reports/trends" more={more}>
          <Headline value={money(trend.soFar.sales)} note={`${t('reports.soFar')}${pct === null ? '' : ` · ${t('reports.vsLastYear', { change: `${pct > 0 ? '+' : ''}${pct}%` })}`}`} />
          <div className="flex h-20 items-end gap-1">
            {trend.months.map((m) => (
              <div key={m.month} className="flex h-full flex-1 items-end" title={`${month.format(new Date(`${m.month}-01T00:00:00Z`))}: ${money(m.sales)}`}>
                <div className="w-full rounded-t bg-neutral-900" style={{ height: `${Math.max(1, (m.sales / highest) * 100)}%` }} />
              </div>
            ))}
          </div>
        </Card>
      )}
      {customers && (
        <Card title={t('reports.customerInsights')} href="/app/reports/customers" more={more}>
          {!customers.length ? <Empty text={t('reports.noProfiles')} /> : (
            <>
              <div className="mb-2 flex flex-wrap gap-2">
                {SEGMENTS.map((s) => (
                  <Link key={s} href={`/app/reports/customers?segment=${s}`}>
                    <SegmentBadge segment={s} label={`${t(`reports.segments.${s}`)} ${customers.filter((c) => c.segment === s).length}`} />
                  </Link>
                ))}
              </div>
              <ul>{customers.slice(0, 3).map((c) => <Row key={c.id} label={<Link className="link" href={`/app/customers/${c.id}`}>{c.name}</Link>} value={money(c.spent)} />)}</ul>
            </>
          )}
        </Card>
      )}
      {stock && (
        <Card title={t('reports.ageing')} href="/app/reports/ageing" more={more}>
          {!stock.length ? <Empty text={t('reports.ageingEmpty')} /> : (
            <ul>
              {ageLabels(t('reports.days'), (n) => t('reports.olderThan', { n })).map((label, i) => (
                <li key={label} className="py-1">
                  <div className="flex justify-between text-xs"><span className="text-neutral-700">{label}</span><span className="tabular-nums text-neutral-500">{money(ages[i]!)}</span></div>
                  <div className="mt-0.5 h-1.5 rounded bg-neutral-100"><div className="h-full rounded bg-neutral-900" style={{ width: `${Math.max(0, (ages[i]! / oldestTotal) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {stock && (
        <Card title={t('reports.deadStock')} href="/app/reports/dead-stock" more={more}>
          {!dead.length ? <Empty text={t('reports.nothingDead', { days: DEAD_DAYS })} /> : (
            <>
              <Headline value={money(dead.reduce((s, r) => s + r.value, 0))} note={`${t('reports.stuckValue')} · ${DEAD_DAYS} ${t('reports.days')}`} />
              <ul>{dead.slice(0, 4).map((r) => <Row key={`${r.itemId}:${r.branchId}`} label={<Link className="link" href={`/app/items/${r.itemId}`}>{r.item}</Link>} value={`${r.qty} ${r.unit} · ${money(r.value)}`} />)}</ul>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
