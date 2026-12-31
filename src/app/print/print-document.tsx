import { stateCode } from '@/modules/gst';
import { amountInWords } from '@/lib/money-words';
import { decimals, moneyFormat } from '@/lib/money';
import { render } from '@/lib/template';
import { PrintAuto } from './print-auto';

export type Format = { bodyHtml: string; customCss: string | null; pageSize: string; marginMm: number };
type Business = { name: string; tradeName: string | null; legalName: string | null; address: string | null; taxId: string | null; logoUrl: string | null; locale: string; timezone: string };

/** A bill, purchase receipt or credit note laid out with a print format. Money is in minor units. */
export function PrintDocument({ format, business, currency, branch, party, number, at, lines, totals, header, footer, declaration }: {
  format: Format; business: Business; currency: string; branch: string;
  party: { name: string; phone?: string | null; email?: string | null; address?: string | null; taxId?: string | null } | null;
  number: string | null; at: Date | null;
  lines: { name: string; sku: string; hsn: string; qty: number; unit: string; price: number; taxPct: string; total: number }[];
  totals: { subtotal: number; discount: number; tax: number; total: number };
  header?: string | null; footer?: string | null; declaration: string;
}) {
  const money = moneyFormat(currency, business.locale);
  const seller = stateCode(business.taxId);
  const buyer = stateCode(party?.taxId);
  const interState = !!seller && !!buyer && seller !== buyer;
  const half = Math.round(totals.tax / 2);
  const when = (options: Intl.DateTimeFormatOptions) => (at ? new Intl.DateTimeFormat(business.locale, { ...options, timeZone: business.timezone }).format(at) : '');
  const body = render(format.bodyHtml, {
    business: {
      name: business.name, tradeName: business.tradeName || business.name, legalName: business.legalName, address: business.address,
      taxId: business.taxId, logoUrl: business.logoUrl, printHeader: header, printFooter: footer, declaration,
    },
    branch: { name: branch },
    customer: party,
    invoice: {
      number, date: when({ year: 'numeric', month: 'short', day: '2-digit' }), datetime: when({ dateStyle: 'short', timeStyle: 'medium', hour12: false }),
      ...totals, hasDiscount: totals.discount > 0, hasTax: totals.tax > 0,
      cgst: interState ? 0 : half, sgst: interState ? 0 : totals.tax - half, igst: interState ? totals.tax : 0,
      words: amountInWords(totals.total, currency, decimals(currency), true),
    },
    lines: lines.map((l, i) => ({ index: i + 1, ...l })),
  }, { money: (v) => money(Number(v) || 0) });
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
