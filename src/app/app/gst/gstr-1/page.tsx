import { getTranslations } from 'next-intl/server';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { gstr1 } from '@/modules/gst';

function defaultRange() {
  const now = new Date();
  const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const to = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return { from, to };
}

export default async function Gstr1({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('gst.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const def = defaultRange();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : def.from;
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : def.to;
  const data = await gstr1(caller, from, to);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.gst') }, { label: 'GSTR-1' }]} title="GSTR-1">
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-xs text-neutral-500">{t('reports.from')}<input className="input !mt-0.5 !h-8" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs text-neutral-500">{t('reports.to')}<input className="input !mt-0.5 !h-8" type="date" name="to" defaultValue={to} /></label>
        <button className="btn !h-8">{t('ui.apply')}</button>
        <a className="btn-quiet !h-8" href={`/api/gst/gstr-1?from=${from}&to=${to}`} download={`gstr1-${data.fp}.json`}>{t('gst.downloadJson')}</a>
      </form>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('gst.b2b')}</p><p className="mt-1.5 text-xl font-semibold">{data.b2b.length}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('gst.b2cl')}</p><p className="mt-1.5 text-xl font-semibold">{data.b2cl.length}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('gst.b2cs')}</p><p className="mt-1.5 text-xl font-semibold">{data.b2cs.length}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('gst.cdnr')}</p><p className="mt-1.5 text-xl font-semibold">{data.cdnr.length}</p></div>
      </div>
      <section className="panel p-4">
        <h2 className="mb-2">{t('gst.summary')}</h2>
        <p>{t('gst.period')}: <span className="font-mono">{data.fp}</span></p>
        <p>{t('gst.grossSales')}: <span className="font-mono">{money(data.gt)}</span></p>
        <p>{t('gst.hsnCount')}: <span className="font-mono">{data.hsn.data.length}</span></p>
      </section>
      <section className="panel p-4">
        <h2 className="mb-2">{t('gst.hsnSummary')}</h2>
        <table className="w-full text-sm">
          <thead className="text-xs text-neutral-500"><tr>
            <th className="py-1 text-start font-normal">HSN</th>
            <th className="py-1 text-end font-normal">{t('billing.taxRate')}</th>
            <th className="py-1 text-end font-normal">{t('billing.subtotal')}</th>
            <th className="py-1 text-end font-normal">IGST</th>
            <th className="py-1 text-end font-normal">CGST</th>
            <th className="py-1 text-end font-normal">SGST</th>
          </tr></thead>
          <tbody>
            {data.hsn.data.map((h) => (
              <tr key={`${h.hsn}-${h.rate}`} className="border-t border-neutral-100">
                <td className="py-1 font-mono">{h.hsn}</td>
                <td className="py-1 text-end">{(h.rate * 100).toFixed(2)}%</td>
                <td className="py-1 text-end font-mono">{money(h.taxable)}</td>
                <td className="py-1 text-end font-mono">{money(h.iamt)}</td>
                <td className="py-1 text-end font-mono">{money(h.camt)}</td>
                <td className="py-1 text-end font-mono">{money(h.samt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Page>
  );
}
