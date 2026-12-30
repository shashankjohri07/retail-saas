import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { stateCode } from '@/modules/gst';
import { amountInWords } from '@/lib/money-words';
import { decimals, moneyFormat, showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getInvoiceForPrint } from '@/modules/selling';
import { PrintAuto } from '../../../print-auto';

/** Full tax-invoice print — Frappe/ERPNext-style layout with letter head,
 *  bill-to block, GST breakup, totals, amount in words, declaration and
 *  signature line. Three layouts via business.printFormat. */
export default async function PrintBill({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const found = await getInvoiceForPrint(caller, id);
  if (!found) notFound();
  const { invoice, customer, branch, lines } = found;
  if (invoice.status !== 'submitted') return <p className="pt-6">Draft bill — submit it before printing.</p>;

  const money = moneyFormat(invoice.currency, business.locale);
  const places = decimals(invoice.currency);
  const format = business.printFormat;
  const isA4 = format === 'a4';
  const thermal = !isA4;
  const width = format === 'thermal_58' ? '54mm' : format === 'thermal_80' ? '76mm' : 'auto';

  // GST split based on buyer state vs seller state.
  const sellerState = stateCode(business.taxId);
  const buyerState = stateCode(customer?.taxId);
  const isInterState = sellerState && buyerState && sellerState !== buyerState;
  const half = Math.round(Number(invoice.tax) / 2);
  const cgst = isInterState ? 0 : half;
  const sgst = isInterState ? 0 : Number(invoice.tax) - half;
  const igst = isInterState ? Number(invoice.tax) : 0;

  const words = amountInWords(Number(invoice.total), invoice.currency, places, true);

  const page = thermal
    ? `@page { size: ${format === 'thermal_58' ? '58mm' : '80mm'} auto; margin: 2mm; }`
    : '@page { size: A4; margin: 15mm 12mm; }';

  const css = `
    @media print {
      .no-print { display: none !important; }
      body { margin: 0; background: #fff; }
    }
    ${page}
    .doc { font-family: ${thermal ? "'Courier New', monospace" : "'Inter', system-ui, sans-serif"};
      color: #000; font-size: ${thermal ? '10px' : '11px'};
      width: ${width}; margin: 0 auto; line-height: 1.4; }
    .doc h1 { font-size: ${thermal ? '13px' : '20px'}; font-weight: 700; margin: 0; text-align: center; letter-spacing: 0.3px; }
    .doc .muted { color: #555; font-size: ${thermal ? '9px' : '10px'}; }
    .doc .divider { border: 0; border-top: 1px solid #000; margin: 6px 0; }
    .doc .dashed { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
    .doc table { width: 100%; border-collapse: collapse; }
    .doc .items th, .doc .items td { padding: ${thermal ? '2px 0' : '4px 6px'};
      vertical-align: top; border-bottom: 1px solid ${thermal ? '#000' : '#e5e5e5'}; }
    .doc .items th { font-weight: 600; text-align: start; font-size: ${thermal ? '9px' : '10px'};
      ${thermal ? '' : 'background: #f5f5f5; border-top: 1px solid #000; border-bottom: 1px solid #000;'} }
    .doc .r { text-align: end; }
    .doc .c { text-align: center; }
    .doc .totals { margin-top: 4px; }
    .doc .totals td { padding: 2px 6px; }
    .doc .totals .grand td { padding-top: 6px; border-top: 1.5px solid #000; font-size: ${thermal ? '12px' : '13px'}; font-weight: 700; }
    .doc .block { ${thermal ? 'margin: 4px 0;' : 'margin: 10px 0; padding: 8px; border: 1px solid #d4d4d4; border-radius: 4px;'} }
    .doc .title { font-size: ${thermal ? '10px' : '11px'}; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; color: #555; margin-bottom: 2px; }
    .doc .foot { margin-top: 10px; font-size: ${thermal ? '9px' : '10px'}; }
    .doc .signature { margin-top: ${thermal ? '14mm' : '18mm'}; text-align: end; }
    .doc .signature .line { display: inline-block; border-top: 1px solid #000; padding-top: 2px; min-width: 50mm; font-size: ${thermal ? '9px' : '10px'}; }
    .doc .logo { max-height: ${thermal ? '14mm' : '18mm'}; max-width: 100%; display: block; }
  `;

  // Two layouts: A4 (full) and Thermal (compact)
  if (thermal) {
    return (
      <>
        <PrintAuto />
        <style>{css}</style>
        <div className="no-print mx-auto max-w-xl pt-6 text-center">
          <button className="btn mt-2" type="button" id="reprint">Print</button>
          <script dangerouslySetInnerHTML={{ __html: "document.getElementById('reprint').addEventListener('click', () => window.print());" }} />
        </div>
        <div className="doc">
          {business.logoUrl && <img src={business.logoUrl} alt="" className="logo" style={{ margin: '0 auto 4px' }} />}
          <h1>{business.tradeName || business.name}</h1>
          <div className="muted c">
            {business.address && <>{business.address}<br /></>}
            {business.taxId && <>GSTIN: {business.taxId}<br /></>}
            {business.printHeader && <>{business.printHeader}<br /></>}
          </div>
          <hr className="dashed" />
          <div className="c">
            <strong>{invoice.number}</strong><br />
            {invoice.submittedAt && new Date(invoice.submittedAt).toLocaleString(business.locale, { timeZone: business.timezone, hour12: false })}
          </div>
          {customer && <div className="muted">To: {customer.name}{customer.phone ? ` · ${customer.phone}` : ''}</div>}
          <hr className="dashed" />
          <table>
            <thead><tr>
              <th style={{ textAlign: 'start' }}>Item</th>
              <th className="r">Qty</th>
              <th className="r">Amt</th>
            </tr></thead>
            <tbody>
              {lines.map(({ line }, i) => (
                <tr key={i}>
                  <td>{line.name}<br /><span className="muted">{Number(line.qty)} × {money(line.price)}</span></td>
                  <td className="r">{Number(line.qty)}</td>
                  <td className="r">{money(Number(line.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <hr className="dashed" />
          <table className="totals">
            <tbody>
              <tr><td>Subtotal</td><td className="r">{money(Number(invoice.subtotal))}</td></tr>
              {Number(invoice.lineDiscount) + Number(invoice.billDiscount) > 0 &&
                <tr><td>Discount</td><td className="r">-{money(Number(invoice.lineDiscount) + Number(invoice.billDiscount))}</td></tr>}
              {Number(invoice.tax) > 0 && <tr><td>Tax</td><td className="r">{money(Number(invoice.tax))}</td></tr>}
              <tr className="grand"><td>Total</td><td className="r">{money(Number(invoice.total))}</td></tr>
            </tbody>
          </table>
          <hr className="dashed" />
          <div className="foot muted c">{business.printFooter || 'Thank you for your business.'}</div>
        </div>
      </>
    );
  }

  // A4 full layout — ERPNext-style tax invoice.
  return (
    <>
      <PrintAuto />
      <style>{css}</style>
      <div className="no-print mx-auto max-w-xl pt-6 text-center">
        <button className="btn mt-2" type="button" id="reprint">Print</button>
        <script dangerouslySetInnerHTML={{ __html: "document.getElementById('reprint').addEventListener('click', () => window.print());" }} />
      </div>
      <div className="doc">
        {/* Letter Head */}
        <table style={{ marginBottom: 12 }}>
          <tbody><tr>
            <td style={{ width: '50%', verticalAlign: 'top' }}>
              {business.logoUrl && <img src={business.logoUrl} alt="" className="logo" />}
              <h1 style={{ textAlign: 'start' }}>{business.tradeName || business.name}</h1>
              <div className="muted">
                {business.legalName && business.legalName !== (business.tradeName || business.name) && <>{business.legalName}<br /></>}
                {business.address && <>{business.address}<br /></>}
              </div>
            </td>
            <td style={{ width: '50%', verticalAlign: 'top', textAlign: 'end' }}>
              <div className="title">Tax Invoice</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{invoice.number}</div>
              <div className="muted">
                Date: {invoice.submittedAt && new Date(invoice.submittedAt).toLocaleDateString(business.locale, { timeZone: business.timezone, year: 'numeric', month: 'short', day: '2-digit' })}<br />
                Branch: {branch.name}<br />
                {business.taxId && <>GSTIN: {business.taxId}</>}
              </div>
            </td>
          </tr></tbody>
        </table>

        {business.printHeader && <div className="muted" style={{ textAlign: 'center', borderTop: '1px solid #e5e5e5', borderBottom: '1px solid #e5e5e5', padding: '4px 0', marginBottom: 10 }}>{business.printHeader}</div>}

        {/* Bill To */}
        <div className="block">
          <div className="title">Bill To</div>
          {customer ? (
            <>
              <div style={{ fontWeight: 600 }}>{customer.name}</div>
              <div className="muted">
                {customer.address && <>{customer.address}<br /></>}
                {customer.phone && <>Phone: {customer.phone}</>}{customer.phone && customer.email ? ' · ' : ''}{customer.email}
                {customer.taxId && <><br />GSTIN: {customer.taxId}</>}
              </div>
            </>
          ) : <div className="muted">Walk-in customer</div>}
        </div>

        {/* Items */}
        <table className="items" style={{ marginTop: 8 }}>
          <thead><tr>
            <th style={{ width: '4%' }}>#</th>
            <th style={{ width: '38%' }}>Item</th>
            <th style={{ width: '8%' }}>HSN</th>
            <th className="r" style={{ width: '8%' }}>Qty</th>
            <th className="r" style={{ width: '12%' }}>Rate</th>
            <th className="r" style={{ width: '10%' }}>Tax</th>
            <th className="r" style={{ width: '20%' }}>Amount</th>
          </tr></thead>
          <tbody>
            {lines.map(({ line, hsn }, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <div style={{ fontWeight: 500 }}>{line.name}</div>
                  <div className="muted">{line.sku}</div>
                </td>
                <td>{hsn ?? ''}</td>
                <td className="r">{Number(line.qty)} {line.unit}</td>
                <td className="r">{money(line.price)}</td>
                <td className="r">{showPercent(line.taxRate)}</td>
                <td className="r">{money(Number(line.total))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <table style={{ marginTop: 10, marginInlineStart: 'auto', width: '45%' }} className="totals">
          <tbody>
            <tr><td>Subtotal</td><td className="r">{money(Number(invoice.subtotal))}</td></tr>
            {Number(invoice.lineDiscount) + Number(invoice.billDiscount) > 0 &&
              <tr><td>Discount</td><td className="r">- {money(Number(invoice.lineDiscount) + Number(invoice.billDiscount))}</td></tr>}
            {cgst > 0 && <tr><td>CGST</td><td className="r">{money(cgst)}</td></tr>}
            {sgst > 0 && <tr><td>SGST</td><td className="r">{money(sgst)}</td></tr>}
            {igst > 0 && <tr><td>IGST</td><td className="r">{money(igst)}</td></tr>}
            <tr className="grand"><td>Total</td><td className="r">{money(Number(invoice.total))}</td></tr>
          </tbody>
        </table>

        {/* Amount in words */}
        <div style={{ marginTop: 8, padding: '6px 8px', background: '#f5f5f5', borderRadius: 4 }}>
          <span className="title" style={{ marginInlineEnd: 6 }}>In words:</span>
          <span style={{ fontWeight: 500 }}>{words}</span>
        </div>

        {/* Declaration + T&C + Signature */}
        <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            {(business.printDeclaration || business.taxId) && (
              <>
                <div className="title">Declaration</div>
                <div className="muted" style={{ fontSize: 10 }}>
                  {business.printDeclaration || 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.'}
                </div>
              </>
            )}
            {business.printFooter && (
              <>
                <div className="title" style={{ marginTop: 8 }}>Terms &amp; Conditions</div>
                <div className="muted" style={{ fontSize: 10, whiteSpace: 'pre-line' }}>{business.printFooter}</div>
              </>
            )}
          </div>
          <div className="signature">
            <div className="muted" style={{ marginBottom: '14mm' }}>For {business.tradeName || business.name}</div>
            <span className="line">Authorised Signatory</span>
          </div>
        </div>

        <div style={{ marginTop: 10, textAlign: 'center', fontSize: 9, color: '#888' }}>
          This is a computer-generated invoice.
        </div>
      </div>
    </>
  );
}
