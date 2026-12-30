import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { trialBalance } from '@/modules/accounts';

function defaultRange() {
  const fmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const now = Date.now();
  return { from: `${new Date(now).getFullYear()}-04-01`, to: fmt.format(new Date(now)) };
}

export default async function TrialBalance({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('account.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const def = defaultRange();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : def.from;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : def.to;
  const rows = await trialBalance(caller, from, to);
  const money = moneyFormat(business.currency, business.locale);
  const totalDebit = rows.reduce((s, r) => s + Number(r.debit), 0);
  const totalCredit = rows.reduce((s, r) => s + Number(r.credit), 0);
  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('accounts.trialBalance') }]} title={t('accounts.trialBalance')}>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
      </form>
      <ListView
        filterBy={1}
        columns={[t('accounts.code'), t('accounts.name'), t('accounts.debit'), t('accounts.credit')]}
        rows={rows.filter((r) => !r.isGroup && (Number(r.debit) || Number(r.credit))).map((r) => ({
          key: r.accountId,
          cells: [
            { text: r.code },
            { text: r.name, node: <Link className="link" href={`/app/accounts/${r.accountId}?from=${from}&to=${to}`}>{r.name}</Link> },
            { text: Number(r.debit) ? money(Number(r.debit)) : '', sort: String(r.debit) },
            { text: Number(r.credit) ? money(Number(r.credit)) : '', sort: String(r.credit) },
          ],
        }))}
      />
      <div className="panel p-4">
        <div className="flex justify-between font-medium">
          <span>Total</span>
          <span>{money(totalDebit)} / {money(totalCredit)}</span>
        </div>
        {totalDebit !== totalCredit && <p className="mt-1 text-red-700">⚠ Debit ≠ Credit (difference: {money(totalDebit - totalCredit)})</p>}
      </div>
    </Page>
  );
}
