import { dayIn } from '@/lib/day';
import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { moneyFormat } from '@/lib/money';
import { paymentModeSplit, salesByDay, topItems } from '@/modules/reports';

const MODE_LABEL: Record<string, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', bank: 'Bank', cheque: 'Cheque' };

/** Three at-a-glance charts for the dashboard. Pure SVG, server-rendered, no JS. */
export async function DashboardCharts() {
  try {
    const [t, { caller, business, can }] = await Promise.all([getTranslations(), pageContext()]);
    if (!can('invoice.read')) return null;

    const to = new Date(`${dayIn(business.timezone)}T00:00:00Z`);
    const from = new Date(to.getTime() - 29 * 24 * 3600 * 1000);
    const range = { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };

    const [daily, top, byMode] = await Promise.all([
      salesByDay(caller, business.timezone, range).catch(() => []),
      topItems(caller, range, 5).catch(() => []),
      can('payment.read') ? paymentModeSplit(caller, range).catch(() => []) : Promise.resolve([]),
    ]);
    const money = moneyFormat(business.currency, business.locale);

    // Fill in missing days so the trend line doesn't lie by omission.
    const byDay = new Map(daily.map((r) => [r.day, Number(r.total)]));
    const days: { day: string; total: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(to.getTime() - i * 24 * 3600 * 1000).toISOString().slice(0, 10);
      days.push({ day: d, total: byDay.get(d) ?? 0 });
    }
    const maxDay = Math.max(1, ...days.map((d) => d.total));
    const maxItem = Math.max(1, ...top.map((t) => Number(t.revenue)));
    const modeTotal = byMode.reduce((s, r) => s + Number(r.total), 0) || 1;

    return (
      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="panel p-4">
          <h2 className="mb-3 !text-sm text-neutral-700">{t('reports.sales')} · 30 days</h2>
          {days.every((d) => d.total === 0) ? (
            <p className="py-10 text-center text-sm text-neutral-400">{t('ui.empty')}</p>
          ) : (
            <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="h-28 w-full text-neutral-900">
              <polyline fill="currentColor" fillOpacity="0.08" stroke="none"
                points={`0,100 ${days.map((d, i) => `${(i / 29) * 300},${100 - (d.total / maxDay) * 90}`).join(' ')} 300,100`} />
              <polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
                points={days.map((d, i) => `${(i / 29) * 300},${100 - (d.total / maxDay) * 90}`).join(' ')} />
            </svg>
          )}
          <p className="mt-2 text-xs text-neutral-500">
            {money(days.reduce((s, d) => s + d.total, 0))} · {days.filter((d) => d.total > 0).length} days
          </p>
        </div>

        <div className="panel p-4">
          <h2 className="mb-3 !text-sm text-neutral-700">{t('reports.topItems')} · 30 days</h2>
          {!top.length ? (
            <p className="py-10 text-center text-sm text-neutral-400">{t('ui.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {top.map((it) => {
                const rev = Number(it.revenue);
                const w = Math.max(2, (rev / maxItem) * 100);
                return (
                  <li key={it.itemId}>
                    <div className="mb-0.5 flex justify-between text-xs">
                      <span className="truncate text-neutral-700">{it.name}</span>
                      <span className="tabular-nums text-neutral-500">{money(rev)}</span>
                    </div>
                    <div className="h-1.5 rounded bg-neutral-100">
                      <div className="h-full rounded bg-neutral-900" style={{ width: `${w}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="panel p-4">
          <h2 className="mb-3 !text-sm text-neutral-700">{t('payments.mode')} · 30 days</h2>
          {!byMode.length ? (
            <p className="py-10 text-center text-sm text-neutral-400">{t('ui.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {byMode.map((r) => {
                const total = Number(r.total);
                const pct = (total / modeTotal) * 100;
                return (
                  <li key={r.mode}>
                    <div className="mb-0.5 flex justify-between text-xs">
                      <span className="text-neutral-700">{MODE_LABEL[r.mode] ?? r.mode}</span>
                      <span className="tabular-nums text-neutral-500">{money(total)} · {pct.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 rounded bg-neutral-100">
                      <div className="h-full rounded bg-neutral-900" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    );
  } catch (err) {
    console.error('DashboardCharts render failed:', err);
    return null;
  }
}
