import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { accountLedger, getAccount } from '@/modules/accounts';

const DAY = 86400000;
function defaultRange() {
  const fmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const now = Date.now();
  return { from: fmt.format(new Date(now - 89 * DAY)), to: fmt.format(new Date(now)) };
}

export default async function LedgerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }, { id }, sp] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('account.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const account = await getAccount(caller, id);
  if (!account) notFound();
  const def = defaultRange();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : def.from;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : def.to;
  const rows = await accountLedger(caller, id, from, to);
  const money = moneyFormat(business.currency, business.locale);

  let running = 0;
  const signed = account.type === 'asset' || account.type === 'expense' ? 1 : -1;
  const withRunning = rows.map((r) => {
    running += signed * (Number(r.debit) - Number(r.credit));
    return { ...r, running };
  });

  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('accounts.chart'), href: '/app/accounts' }, { label: `${account.code} ${account.name}` }]} title={`${account.code} ${account.name}`}>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
      </form>
      {!rows.length && <p className="text-neutral-500">{t('accounts.noPostings')}</p>}
      {rows.length > 0 && (
        <ListView
          filterBy={0}
          columns={[t('billing.date'), t('billing.number'), t('accounts.debit'), t('accounts.credit'), t('accounts.balance')]}
          rows={withRunning.map((r) => ({
            key: r.id,
            cells: [
              { text: dayFormat(business.locale)(r.postingDate), sort: r.postingDate },
              { text: r.number, node: <Link className="link" href={r.refType === 'invoice' ? `/app/billing/${r.refId}` : r.refType === 'payment' ? `/app/payments/${r.refId}` : r.refType === 'receipt' ? `/app/receipts/${r.refId}` : r.refType === 'return' ? `/app/returns/${r.refId}` : '#'}>{r.number}</Link> },
              { text: Number(r.debit) ? money(Number(r.debit)) : '', sort: String(r.debit) },
              { text: Number(r.credit) ? money(Number(r.credit)) : '', sort: String(r.credit) },
              { text: money(r.running), sort: String(r.running) },
            ],
          }))}
        />
      )}
    </Page>
  );
}
