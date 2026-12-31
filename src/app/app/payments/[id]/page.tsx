import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Assignments } from '@/components/assignments';
import { Attachments } from '@/components/attachments';
import { Timeline } from '@/components/timeline';
import { pageContext } from '@/lib/page';
import { billingBranches, customerCatalog, getPayment } from '@/modules/selling';
import { PaymentForm } from '../payment-form';

export default async function PaymentDetail({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('payment.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const row = await getPayment(caller, id);
  if (!row) notFound();
  const [branches, customers] = await Promise.all([billingBranches(caller), customerCatalog(caller)]);
  return (
    <PaymentForm
      payment={{
        id: row.payment.id, number: row.payment.number, status: row.payment.status, branchId: row.payment.branchId,
        party: { id: row.party.id, name: row.party.name },
        mode: row.payment.mode, reference: row.payment.reference ?? '',
        receivedAt: row.payment.receivedAt, amount: row.payment.amount,
        notes: row.payment.notes ?? '',
        allocations: row.allocations.filter((a) => a.targetType === 'invoice').map((a) => ({ targetType: 'invoice', targetId: a.targetId, amount: a.amount })),
      }}
      branches={branches} currency={business.currency} locale={business.locale}
      canSubmit={can('payment.submit') || can('payment.cancel')}
      customerCatalog={customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null }))}
      after={<><Attachments entityType="payment" entityId={id} /><Timeline entityType="payment" entityId={id} /><Assignments entityType="payment" entityId={id} /></>} />
  );
}
