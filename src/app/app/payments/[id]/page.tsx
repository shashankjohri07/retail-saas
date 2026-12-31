import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { pageContext } from '@/lib/page';
import { supplierCatalog } from '@/modules/buying';
import { billingBranches, customerCatalog, getPayment } from '@/modules/selling';
import { PaymentForm } from '../payment-form';

export default async function PaymentDetail({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('payment.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const row = await getPayment(caller, id);
  if (!row) notFound();
  const { partyType } = row.payment;
  const [branches, parties] = await Promise.all([billingBranches(caller), partyType === 'supplier' ? supplierCatalog(caller) : customerCatalog(caller)]);
  return (
    <PaymentForm
      payment={{
        id: row.payment.id, number: row.payment.number, status: row.payment.status, branchId: row.payment.branchId,
        partyType, party: { id: row.party.id ?? '', name: row.party.id ? row.party.name : t('billing.walkIn') }, parts: row.parts,
        mode: row.payment.mode, reference: row.payment.reference ?? '',
        receivedAt: row.payment.receivedAt, amount: row.payment.amount,
        notes: row.payment.notes ?? '',
        allocations: row.allocations.map((a) => ({ targetId: a.targetId, amount: a.amount })),
      }}
      branches={branches} currency={business.currency} locale={business.locale}
      canSubmit={can('payment.submit') || can('payment.cancel')}
      partyCatalog={parties.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null }))}
      sidebar={<RecordSidebar entityType="payment" entityId={id} />}
      after={<Timeline entityType="payment" entityId={id} />} />
  );
}
