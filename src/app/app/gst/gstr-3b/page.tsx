import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { gstr3b } from '@/modules/gst';

function defaultRange() {
  const now = new Date();
  const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const to = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return { from, to };
}

export default async function Gstr3b({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('gst.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const def = defaultRange();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : def.from;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : def.to;
  const data = await gstr3b(caller, from, to);
  const money = moneyFormat(business.currency, business.locale);
  const o = data.sup_details.osup_det;
  return (
    <Page crumbs={[{ label: t('nav.gst') }, { label: 'GSTR-3B' }]} title="GSTR-3B">
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
        <a className="btn-quiet !h-8" href={`/api/gst/gstr-3b?from=${from}&to=${to}`} download={`gstr3b-${data.ret_period}.json`}>{t('gst.downloadJson')}</a>
      </form>
      <section className="panel p-4">
        <h2 className="mb-2">3.1(a) {t('gst.outwardTaxable')}</h2>
        <table className="w-full text-sm">
          <tbody>
            <tr><td className="py-1">{t('billing.subtotal')}</td><td className="py-1 text-end font-mono">{money(o.txval)}</td></tr>
            <tr><td className="py-1">IGST</td><td className="py-1 text-end font-mono">{money(o.iamt)}</td></tr>
            <tr><td className="py-1">CGST</td><td className="py-1 text-end font-mono">{money(o.camt)}</td></tr>
            <tr><td className="py-1">SGST</td><td className="py-1 text-end font-mono">{money(o.samt)}</td></tr>
            <tr className="border-t border-neutral-200 font-medium"><td className="pt-2">{t('billing.total')}</td><td className="pt-2 text-end font-mono">{money(o.txval + o.iamt + o.camt + o.samt)}</td></tr>
          </tbody>
        </table>
      </section>
      <section className="panel p-4">
        <h2 className="mb-2">{t('gst.summary')}</h2>
        <p>{t('gst.period')}: <span className="font-mono">{data.ret_period}</span></p>
        <p>{t('gst.grossSales')}: <span className="font-mono">{money(data._summary.gross_sales)}</span> ({data._summary.bill_count} bills)</p>
        <p>{t('gst.returns')}: <span className="font-mono">{money(data._summary.returns)}</span> ({data._summary.return_count})</p>
        <p>{t('gst.netSales')}: <span className="font-mono">{money(data._summary.net_sales)}</span></p>
      </section>
    </Page>
  );
}
