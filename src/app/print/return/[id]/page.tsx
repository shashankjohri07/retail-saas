import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getReturnForPrint } from '@/modules/selling';
import { activeFormat } from '@/modules/print';
import { PrintDocument } from '../../print-document';

export default async function PrintReturn({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string }> }) {
  const [t, { caller, can, business }, { id }, sp] = await Promise.all([getTranslations(), pageContext(), params, searchParams]);
  if (!can('invoice.return') || !can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const found = await getReturnForPrint(caller, id);
  if (!found) notFound();
  const { ret, bill, customer, branch, lines } = found;
  if (ret.status !== 'submitted') return <p className="pt-6">{t('print.returnCancelled')}</p>;
  const format = await activeFormat(caller, 'return', sp.format);
  if (!format) return <p className="pt-6">{t('print.noFormat')}</p>;
  return (
    <PrintDocument format={format} business={business} currency={ret.currency} branch={branch}
      party={customer && { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address, taxId: customer.taxId }}
      number={ret.number} at={ret.createdAt}
      lines={lines.map(({ line, hsn }) => ({ name: line.name, sku: line.sku, hsn: hsn ?? '', qty: Number(line.qty), unit: line.unit, price: Number(line.price), taxPct: showPercent(line.taxRate), total: Number(line.total) }))}
      totals={{ subtotal: Number(ret.subtotal), discount: Number(ret.subtotal) + Number(ret.tax) - Number(ret.total), tax: Number(ret.tax), total: Number(ret.total) }}
      header={[t('print.against', { number: bill ?? '' }), ret.reason].filter(Boolean).join(' · ')}
      footer={business.printFooter} declaration={t('print.returnDeclaration')} />
  );
}
