import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { balanceSheet } from '@/modules/accounts';

function today() {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export default async function BalanceSheet({ searchParams }: { searchParams: Promise<{ asOf?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('account.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const asOf = sp.asOf && /^\d{4}-\d{2}-\d{2}$/.test(sp.asOf) ? sp.asOf : today();
  const bs = await balanceSheet(caller, asOf);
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
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('accounts.balanceSheet') }]} title={t('accounts.balanceSheet')}>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('accounts.asOf')}<input className="input !mt-0.5 !h-8" type="date" name="asOf" defaultValue={asOf} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
      </form>
      <div className="grid gap-4 md:grid-cols-2">
        {section(t('accounts.asset'), bs.asset, bs.totalAsset)}
        <div className="space-y-4">
          {section(t('accounts.liability'), bs.liability, bs.totalLiability)}
          {section(t('accounts.equity'), bs.equity, bs.totalEquity)}
        </div>
      </div>
      <section className="panel p-4">
        <div className="flex justify-between text-lg font-semibold">
          <span>{t('accounts.totalAsset')} = {t('accounts.totalLiabEq')}</span>
          <span className="font-mono">{money(bs.totalAsset)} / {money(bs.totalLiability + bs.totalEquity)}</span>
        </div>
        {bs.difference !== 0 && <p className="mt-1 text-red-700">⚠ Difference: {money(bs.difference)}</p>}
      </section>
    </Page>
  );
}
