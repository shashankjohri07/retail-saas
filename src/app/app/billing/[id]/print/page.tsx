import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getInvoice } from '@/modules/selling';
import { PrintAuto } from '../../../print-auto';

/** Print-only page. Auto-triggers window.print(); reads print_format from business. */
export default async function PrintBill({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const found = await getInvoice(caller, id);
  if (!found) notFound();
  const { invoice, customer, lines } = found;
  if (invoice.status !== 'submitted') return <p className="pt-6">{t('billing.drafts')}: print disabled.</p>;
  const money = moneyFormat(invoice.currency, business.locale);
  const format = business.printFormat;
  const narrow = format !== 'a4';

  const page = narrow
    ? `@page { size: ${format === 'thermal_58' ? '58mm' : '80mm'} auto; margin: 2mm; }`
    : '@page { size: A4; margin: 15mm; }';

  return (
    <>
      <PrintAuto />
      <style>{`
        @media print { .no-print { display: none !important; } body { margin: 0; } }
        ${page}
        .receipt { font-family: ${narrow ? "'Courier New', monospace" : "'Inter', system-ui, sans-serif"}; color: #000; font-size: ${narrow ? '10px' : '12px'}; width: ${format === 'thermal_58' ? '54mm' : format === 'thermal_80' ? '76mm' : 'auto'}; margin: 0 auto; }
        .receipt h1 { font-size: ${narrow ? '12px' : '18px'}; font-weight: 700; margin: 0 0 4px; text-align: center; }
        .receipt .sub { text-align: center; font-size: ${narrow ? '9px' : '11px'}; margin-bottom: 8px; }
        .receipt hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
        .receipt table { width: 100%; border-collapse: collapse; }
        .receipt th, .receipt td { text-align: left; padding: 2px 0; }
        .receipt .r { text-align: right; }
        .receipt .totals td { padding: 1px 0; }
        .receipt .grand { font-weight: 700; font-size: ${narrow ? '12px' : '14px'}; }
        .receipt .foot { text-align: center; margin-top: 8px; font-size: ${narrow ? '9px' : '11px'}; }
      `}</style>
      <div className="no-print mx-auto max-w-xl pt-6 text-center">
        <p className="text-sm text-neutral-600">{t('print.helping')}</p>
        <button className="btn mt-2" onClick={undefined} type="button" id="reprint">{t('print.print')}</button>
        <script dangerouslySetInnerHTML={{ __html: "document.getElementById('reprint').addEventListener('click', () => window.print());" }} />
      </div>
      <div className="receipt">
        <h1>{business.tradeName || business.name}</h1>
        <div className="sub">
          {business.address && <>{business.address}<br /></>}
          {business.taxId && <>GSTIN: {business.taxId}<br /></>}
        </div>
        <hr />
        <div className="sub">
          <strong>{invoice.number}</strong><br />
          {invoice.submittedAt && new Date(invoice.submittedAt).toLocaleString(business.locale, { timeZone: business.timezone })}<br />
          {customer && <>{t('nav.customers')}: {customer.name}</>}
        </div>
        <hr />
        <table>
          <thead>
            <tr><th>{t('billing.item')}</th><th className="r">{t('billing.qty')}</th><th className="r">{t('billing.amount')}</th></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>{l.item.name}<br /><span style={{ fontSize: narrow ? '8px' : '10px' }}>{Number(l.qty)} × {money(l.item.price)}</span></td>
                <td className="r">{Number(l.qty)}</td>
                <td className="r">{money(Math.round(l.item.price * Number(l.qty)))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <hr />
        <table className="totals">
          <tbody>
            <tr><td>{t('billing.subtotal')}</td><td className="r">{money(Number(invoice.subtotal))}</td></tr>
            {Number(invoice.lineDiscount) + Number(invoice.billDiscount) > 0 && <tr><td>{t('billing.discount')}</td><td className="r">-{money(Number(invoice.lineDiscount) + Number(invoice.billDiscount))}</td></tr>}
            {Number(invoice.tax) > 0 && <tr><td>{t('billing.tax')}</td><td className="r">{money(Number(invoice.tax))}</td></tr>}
            <tr className="grand"><td>{t('billing.total')}</td><td className="r">{money(Number(invoice.total))}</td></tr>
          </tbody>
        </table>
        <hr />
        <div className="foot">{t('print.thanks')}</div>
      </div>
    </>
  );
}
