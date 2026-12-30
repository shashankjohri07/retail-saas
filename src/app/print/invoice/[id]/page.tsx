import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { stateCode } from '@/modules/gst';
import { amountInWords } from '@/lib/money-words';
import { decimals, moneyFormat, showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getInvoiceForPrint } from '@/modules/selling';
import { activeFormat } from '@/modules/print';
import { render } from '@/lib/template';
import { PrintAuto } from '../../print-auto';

/** Template-driven print. Picks the active format for the doctype (or the one
 *  passed as ?format=<id>) and renders it with data assembled below. */
export default async function PrintInvoice({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ format?: string }>;
}) {
  const [t, { caller, can, business }, { id }, sp] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const found = await getInvoiceForPrint(caller, id);
  if (!found) notFound();
  const { invoice, customer, branch, lines } = found;
  if (invoice.status !== 'submitted') return <p className="pt-6">Draft bill — submit it before printing.</p>;

  const format = await activeFormat(caller, 'invoice', sp.format);
  if (!format) return <p className="pt-6">No print format configured.</p>;

  const money = moneyFormat(invoice.currency, business.locale);
  const places = decimals(invoice.currency);
  const sellerState = stateCode(business.taxId);
  const buyerState = stateCode(customer?.taxId);
  const isInterState = sellerState && buyerState && sellerState !== buyerState;
  const half = Math.round(Number(invoice.tax) / 2);
  const discount = Number(invoice.lineDiscount) + Number(invoice.billDiscount);

  const data = {
    business: {
      name: business.name, tradeName: business.tradeName || business.name,
      legalName: business.legalName, address: business.address,
      taxId: business.taxId, logoUrl: business.logoUrl,
      printHeader: business.printHeader, printFooter: business.printFooter,
      declaration: business.printDeclaration || 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    },
    branch: { name: branch.name },
    customer: customer ? {
      name: customer.name, phone: customer.phone, email: customer.email,
      address: customer.address, taxId: customer.taxId,
    } : null,
    invoice: {
      number: invoice.number, status: invoice.status,
      date: invoice.submittedAt && new Date(invoice.submittedAt).toLocaleDateString(business.locale, { timeZone: business.timezone, year: 'numeric', month: 'short', day: '2-digit' }),
      datetime: invoice.submittedAt && new Date(invoice.submittedAt).toLocaleString(business.locale, { timeZone: business.timezone, hour12: false }),
      subtotal: Number(invoice.subtotal),
      discount, hasDiscount: discount > 0,
      tax: Number(invoice.tax), hasTax: Number(invoice.tax) > 0,
      cgst: isInterState ? 0 : half,
      sgst: isInterState ? 0 : Number(invoice.tax) - half,
      igst: isInterState ? Number(invoice.tax) : 0,
      total: Number(invoice.total),
      words: amountInWords(Number(invoice.total), invoice.currency, places, true),
    },
    lines: lines.map(({ line, hsn }, i) => ({
      index: i + 1, name: line.name, sku: line.sku, hsn: hsn ?? '',
      qty: Number(line.qty), unit: line.unit,
      price: Number(line.price), taxPct: showPercent(line.taxRate),
      total: Number(line.total),
    })),
  };

  const body = render(format.bodyHtml, data, {
    money: (v) => money(Number(v) || 0),
  });

  const pageSize = format.pageSize === 'thermal_58' ? '58mm auto' : format.pageSize === 'thermal_80' ? '80mm auto' : 'A4';

  return (
    <>
      <PrintAuto />
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { margin: 0; background: #fff; }
        }
        @page { size: ${pageSize}; margin: ${format.marginMm}mm; }
        ${format.customCss ?? ''}
      `}</style>
      <div className="no-print mx-auto max-w-xl pt-6 text-center">
        <button className="btn mt-2" type="button" id="reprint">Print</button>
        <script dangerouslySetInnerHTML={{ __html: "document.getElementById('reprint').addEventListener('click', () => window.print());" }} />
      </div>
      <div dangerouslySetInnerHTML={{ __html: body }} />
    </>
  );
}
