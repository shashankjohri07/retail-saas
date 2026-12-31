import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cancelInvoice, deleteDraft } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { BillPayments } from '@/components/bill-payments';
import { DocEmail } from '@/components/doc-email';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { pageContext } from '@/lib/page';
import { billingBranches, customerCatalog, getInvoice } from '@/modules/selling';
import { posCatalog } from '@/modules/stock';
import { BillForm } from '../bill-form';

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, date, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const [found, branches, customers, items] = await Promise.all([getInvoice(caller, id), billingBranches(caller), customerCatalog(caller), posCatalog(caller)]);
  if (!found) notFound();
  const { invoice, customer, lines } = found;
  const number = invoice.number ?? t('billing.draft');
  return (
    <BillForm key={`${id}-${invoice.status}`}
      bill={{ id, number: invoice.number, status: invoice.status, awaitingApproval: invoice.awaitingApproval, branchId: invoice.branchId, customer, discountType: invoice.discountType, discountValue: invoice.discountValue, currency: invoice.currency, exchangeRate: Number(invoice.exchangeRate), lines }}
      branches={branches} currency={invoice.currency} locale={business.locale} date={date.format(invoice.submittedAt ?? invoice.createdAt)}
      canSave={can('invoice.write')} canSubmit={can('invoice.submit')} canCreate={can('invoice.create')} canReturn={can('invoice.return')} canReceive={can('payment.create') && can('payment.submit')}
      before={invoice.status === 'submitted' ? <BillPayments invoiceId={id} /> : null}
      allowMultiCurrency={business.allowMultiCurrency} baseCurrency={business.currency}
      customerCatalog={customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null })) as never}
      itemCatalog={items}
      menu={<ActionsMenu items={[
        ...(invoice.status === 'submitted' && can('invoice.cancel') ? [{ label: t('billing.cancel'), danger: true, confirm: t('confirm.cancelBill', { number }), action: cancelInvoice, fields: { id } }] : []),
        ...(invoice.status === 'draft' && can('invoice.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteDraft'), action: deleteDraft, fields: { id } }] : []),
      ]} />}
      sidebar={<RecordSidebar entityType="invoice" entityId={id} />}
      after={<>
        <DocEmail entityType="invoice" entityId={id}
          defaultTo={customer?.email ?? null}
          defaultSubject={`${t('billing.title')} ${number} — ${business.name}`}
          defaultBody={`Hello${customer ? ` ${customer.name}` : ''},\n\nPlease find your invoice ${number} attached. Total: ${invoice.currency} ${(invoice.total / 100).toFixed(2)}.\n\nThank you.\n${business.name}`}
          link={invoice.status === 'submitted' ? `/print/invoice/${id}` : undefined} />
        <Timeline entityType="invoice" entityId={id} />
      </>} />
  );
}
