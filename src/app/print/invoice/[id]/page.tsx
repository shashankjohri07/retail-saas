import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getInvoiceForPrint } from '@/modules/selling';
import { activeFormat } from '@/modules/print';
import { PrintDocument } from '../../print-document';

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

  return (
    <PrintDocument format={format} business={business} currency={invoice.currency} branch={branch.name}
      party={customer ? { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address, taxId: customer.taxId } : null}
      number={invoice.number} at={invoice.submittedAt}
      lines={lines.map(({ line, hsn }) => ({ name: line.name, sku: line.sku, hsn: hsn ?? '', qty: Number(line.qty), unit: line.unit, price: Number(line.price), taxPct: showPercent(line.taxRate), total: Number(line.total) }))}
      totals={{ subtotal: Number(invoice.subtotal), discount: Number(invoice.lineDiscount) + Number(invoice.billDiscount), tax: Number(invoice.tax), total: Number(invoice.total) }}
      header={business.printHeader} footer={business.printFooter}
      declaration={business.printDeclaration || 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.'} />
  );
}
