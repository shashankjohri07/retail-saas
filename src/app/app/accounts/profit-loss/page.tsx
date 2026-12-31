import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { profitAndLoss } from '@/modules/accounts';

/** The financial year so far, which starts on 1 April. */
function defaultRange(timeZone: string) {
  const to = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const year = Number(to.slice(0, 4)) - (Number(to.slice(5, 7)) < 4 ? 1 : 0);
  return { from: `${year}-04-01`, to };
}

export default async function ProfitLoss({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('account.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const def = defaultRange(business.timezone);
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : def.from;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : def.to;
  const pl = await profitAndLoss(caller, from, to);
  const money = moneyFormat(business.currency, business.locale);
  const section = (title: string, rows: { code: string; name: string; balance: number }[], total: number) => (
    <section className="panel p-4">
      <h2 className="mb-2">{title}</h2>
      <table className="w-full text-sm">
        <tbody>
          {rows.map((r) => (
            <tr key={r.code || r.name}><td className="py-1">{r.code} {r.name}</td><td className="py-1 text-end font-mono">{money(r.balance)}</td></tr>
          ))}
          <tr className="border-t border-neutral-200 font-medium"><td className="pt-2">Total</td><td className="pt-2 text-end font-mono">{money(total)}</td></tr>
        </tbody>
      </table>
    </section>
  );
  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('accounts.profitLoss') }]} title={t('accounts.profitLoss')}>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
      </form>
      {section(t('accounts.income'), pl.income, pl.totalIncome)}
      {section(t('accounts.expense'), pl.expense, pl.totalExpense)}
      <section className="panel p-4">
        <div className={`flex justify-between text-lg font-semibold ${pl.netProfit >= 0 ? 'text-green-700' : 'text-red-700'}`}>
          <span>{t('accounts.netProfit')}</span>
          <span className="font-mono">{money(pl.netProfit)}</span>
        </div>
      </section>
    </Page>
  );
}
