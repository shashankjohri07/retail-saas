import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cancelReceipt, deleteReceiptDraft } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { pageContext } from '@/lib/page';
import { getReceipt, receivingBranches, supplierCatalog } from '@/modules/buying';
import { purchaseCatalog } from '@/modules/stock';
import { ReceiptForm } from '../receipt-form';

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, date, business, modules }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!modules.buying) notFound();
  if (!can('receipt.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const [found, branches, suppliers, items] = await Promise.all([getReceipt(caller, id), receivingBranches(caller), supplierCatalog(caller), purchaseCatalog(caller)]);
  if (!found) notFound();
  const { receipt, supplier, lines } = found;
  const number = receipt.number ?? t('receipts.draft');
  return (
    <ReceiptForm key={`${id}-${receipt.status}`}
      receipt={{ id, number: receipt.number, status: receipt.status, branchId: receipt.branchId, supplier, lines }}
      branches={branches} currency={receipt.currency} locale={business.locale} date={date.format(receipt.submittedAt ?? receipt.createdAt)}
      canSave={can('receipt.write')} canSubmit={can('receipt.submit')} canCreate={can('receipt.create')}
      supplierCatalog={suppliers.map((s) => ({ id: s.id, name: s.name, phone: s.phone ?? null })) as never}
      itemCatalog={items.map((i) => ({ id: i.id, name: i.name, sku: i.sku, unit: i.unit, price: Number(i.price), taxRate: i.taxRate })) as never}
      menu={<>{receipt.status === 'submitted' && can('payment.create') && can('supplier.read') && <Link className="btn-quiet" href={`/app/payments/new?type=supplier&party=${supplier.id}`}>{t('payments.paySupplier')}</Link>}<ActionsMenu items={[
        ...(receipt.status === 'submitted' && can('receipt.cancel') ? [{ label: t('receipts.cancel'), danger: true, confirm: t('confirm.cancelReceipt', { number }), action: cancelReceipt, fields: { id } }] : []),
        ...(receipt.status === 'draft' && can('receipt.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteDraft'), action: deleteReceiptDraft, fields: { id } }] : []),
      ]} /></>}
      sidebar={<RecordSidebar entityType="receipt" entityId={id} />}
      after={<Timeline entityType="receipt" entityId={id} />} />
  );
}
