import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { getSupplier, supplierCatalog } from '@/modules/buying';
import { billingBranches, billPayments, customerCatalog, getCustomer } from '@/modules/selling';
import { PaymentForm } from '../payment-form';

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ type?: string; party?: string; bill?: string }> }) {
  const [t, { caller, can, business, modules }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  const partyType = sp.type === 'supplier' ? 'supplier' as const : 'customer' as const;
  if (!can('payment.create') || (partyType === 'supplier' && !(modules.buying && can('supplier.read')))) return <p className="pt-6">{t('noAccess')}</p>;
  const [branches, parties, chosen, bill] = await Promise.all([
    billingBranches(caller),
    partyType === 'supplier' ? supplierCatalog(caller) : customerCatalog(caller),
    !sp.party ? null : partyType === 'supplier' ? getSupplier(caller, sp.party) : getCustomer(caller, sp.party),
    partyType === 'customer' && sp.bill && can('payment.read') && z.uuid().safeParse(sp.bill).success ? billPayments(caller, sp.bill) : null,
  ]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const id = newId();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: business.timezone }).format(new Date());
  return (
    <PaymentForm key={id} isNew
      payment={{ id, number: null, status: 'draft', branchId: branches[0]!.id, partyType, party: chosen && { id: chosen.id, name: chosen.name }, mode: 'cash', reference: '', receivedAt: today, amount: bill?.due ?? 0, notes: '', allocations: bill?.due ? [{ targetId: sp.bill!, amount: bill.due }] : [] }}
      branches={branches} currency={business.currency} locale={business.locale}
      canSubmit={can('payment.submit')}
      target={bill?.due ? { id: sp.bill!, due: bill.due } : undefined}
      partyCatalog={parties.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null }))} />
  );
}
