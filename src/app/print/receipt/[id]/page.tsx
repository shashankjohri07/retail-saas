import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getReceiptForPrint } from '@/modules/buying';
import { activeFormat } from '@/modules/print';
import { PrintDocument } from '../../print-document';

export default async function PrintReceipt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string }> }) {
  const [t, { caller, can, business }, { id }, sp] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('receipt.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const found = await getReceiptForPrint(caller, id);
  if (!found) notFound();
  const { receipt, supplier, branch, lines } = found;
  if (receipt.status !== 'submitted') return <p className="pt-6">{t('print.submitFirst')}</p>;
  const format = await activeFormat(caller, 'receipt', sp.format);
  if (!format) return <p className="pt-6">{t('print.noFormat')}</p>;
  return (
    <PrintDocument format={format} business={business} currency={receipt.currency} branch={branch}
      party={supplier && { name: supplier.name, phone: supplier.phone, email: supplier.email, address: supplier.address, taxId: supplier.taxId }}
      number={receipt.number} at={receipt.submittedAt}
      lines={lines.map(({ line, hsn }) => ({ name: line.name, sku: line.sku, hsn: hsn ?? '', qty: Number(line.qty), unit: line.unit, price: Number(line.rate), taxPct: showPercent(line.taxRate), total: Number(line.total) }))}
      totals={{ subtotal: Number(receipt.subtotal), discount: 0, tax: Number(receipt.tax), total: Number(receipt.total) }}
      footer={t('print.receiptFooter')} declaration={t('print.receiptDeclaration')} />
  );
}
