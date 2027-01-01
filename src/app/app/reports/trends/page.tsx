import { getTranslations } from 'next-intl/server';
import { Stat } from '@/components/insights';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { change, trends } from '@/modules/reports';

const signed = (pct: number) => `${pct > 0 ? '+' : ''}${pct}%`;

export default async function TrendsReport() {
  const [t, { caller, can, business, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const buying = modules.buying && can('receipt.read');
  const { months, soFar, lastMonth, lastYear } = await trends(caller, business.timezone, buying);
  const money = moneyFormat(business.currency, business.locale);
  const format = new Intl.DateTimeFormat(business.locale, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const name = (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
  const average = (total: { sales: number; bills: number }) => (total.bills ? Math.round(total.sales / total.bills) : 0);
  const versus = (now: number, month: number, year: number) => {
    const [m, y] = [change(now, month), change(now, year)];
    return [m === null ? null : t('reports.vsLastMonth', { change: signed(m) }), y === null ? null : t('reports.vsLastYear', { change: signed(y) })]
      .filter(Boolean).join(' · ') || t('reports.noComparison');
  };
  const highest = Math.max(1, ...months.map((m) => m.sales));
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.trends') }]} title={t('reports.trends')}>
      <p className="text-xs text-neutral-500">{t('reports.trendsHelp')}</p>
      <h2 className="!text-base">{t('reports.soFar')}</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t('reports.netSales')} value={money(soFar.sales)} note={versus(soFar.sales, lastMonth.sales, lastYear.sales)} />
        <Stat label={t('reports.bills')} value={soFar.bills} note={versus(soFar.bills, lastMonth.bills, lastYear.bills)} />
        <Stat label={t('reports.averageBill')} value={money(average(soFar))} note={versus(average(soFar), average(lastMonth), average(lastYear))} />
      </div>
      {months.every((m) => !m.sales && !m.bills && !m.purchases) ? <p className="py-16 text-center text-neutral-500">{t('reports.trendsEmpty')}</p> : (
        <>
          <div className="panel p-4">
            <h2 className="mb-3 !text-sm text-neutral-700">{t('reports.netSales')}</h2>
            <div className="flex h-40 items-end gap-1.5">
              {months.map((m) => (
                <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1" title={`${name(m.month)}: ${money(m.sales)}`}>
                  <div className="rounded-t bg-neutral-900" style={{ height: `${Math.max(0, (m.sales / highest) * 100)}%` }} />
                  <span className="truncate text-center text-[10px] text-neutral-500">{name(m.month)}</span>
                </div>
              ))}
            </div>
          </div>
          <ListView
            columns={[t('reports.month'), t('reports.netSales'), t('reports.bills'), t('reports.averageBill'), ...(buying ? [t('reports.purchases')] : []), t('reports.yearAgo'), t('reports.yearChange')]}
            rows={[...months].reverse().map((m, i) => {
              // The running month is set against the same days last year, not the whole month.
              const yearAgo = i === 0 ? lastYear.sales : m.yearAgo;
              const pct = change(m.sales, yearAgo);
              const cell = (value: number) => ({ text: money(value), sort: String(value), align: 'end' as const });
              return {
                key: m.month,
                cells: [
                  { text: name(m.month), sort: m.month },
                  cell(m.sales),
                  { text: String(m.bills), align: 'end' as const },
                  cell(average(m)),
                  ...(buying ? [cell(m.purchases)] : []),
                  cell(yearAgo),
                  { text: pct === null ? '—' : signed(pct), sort: String(pct ?? -999999), align: 'end' as const },
                ],
              };
            })}
          />
        </>
      )}
    </Page>
  );
}
