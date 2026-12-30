import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { receivingBranches, supplierCatalog } from '@/modules/buying';
import { purchaseCatalog } from '@/modules/stock';
import { ReceiptForm } from '../receipt-form';

export default async function NewReceipt() {
  const [t, { caller, can, business, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('receipt.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const [branches, suppliers, items] = await Promise.all([receivingBranches(caller), supplierCatalog(caller), purchaseCatalog(caller)]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  return (
    <ReceiptForm key={id} isNew receipt={{ id, number: null, status: 'draft', branchId: branches[0]!.id, supplier: { id: '', name: '' }, lines: [] }}
      branches={branches} currency={business.currency} locale={business.locale} canSave canCreate canSubmit={can('receipt.submit')}
      supplierCatalog={suppliers.map((s) => ({ id: s.id, name: s.name, phone: s.phone ?? null })) as never}
      itemCatalog={items.map((i) => ({ id: i.id, name: i.name, sku: i.sku, unit: i.unit, price: Number(i.price), taxRate: i.taxRate })) as never} />
  );
}
