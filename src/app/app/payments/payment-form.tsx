'use client';

import { UserSearch, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { cancelPayment, deletePayment, findCustomers, findOpenInvoices, savePayment } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Indicator, Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest } from '@/components/suggest';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat, parseDecimal, showDecimal } from '@/lib/money';
import { STATUS_TONE } from '../billing/status';

const PAYMENT_MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;

type Party = { id: string; name: string; phone?: string | null };
type OpenBill = { id: string; number: string | null; submittedAt: Date | null; total: number; allocated: number; outstanding: number };
type Mode = (typeof PAYMENT_MODES)[number];

export type Payment = {
  id: string; number: string | null; status: 'draft' | 'submitted' | 'cancelled'; branchId: string;
  party: Party | null; mode: Mode; reference: string; receivedAt: string; amount: number; notes: string;
  allocations: { targetType: 'invoice'; targetId: string; amount: number }[];
};

export function PaymentForm({ payment, isNew, branches, currency, locale, canSubmit, customerCatalog, after, sidebar }: {
  payment: Payment; isNew?: boolean; branches: { id: string; name: string }[]; currency: string; locale: string;
  canSubmit: boolean;
  customerCatalog?: Party[];
  after?: ReactNode; sidebar?: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const places = decimals(currency);
  const money = moneyFormat(currency, locale);
  const readOnly = payment.status !== 'draft';

  const [branchId, setBranchId] = useState(payment.branchId);
  const [party, setParty] = useState(payment.party);
  const [mode, setMode] = useState<Mode>(payment.mode);
  const [reference, setReference] = useState(payment.reference);
  const [receivedAt, setReceivedAt] = useState(payment.receivedAt);
  const [amount, setAmount] = useState(payment.amount ? showDecimal(payment.amount, places) : '');
  const [notes, setNotes] = useState(payment.notes);
  const [openBills, setOpenBills] = useState<OpenBill[]>([]);
  const [allocations, setAllocations] = useState<Record<string, string>>(
    Object.fromEntries(payment.allocations.map((a) => [a.targetId, showDecimal(a.amount, places)])),
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const edit = (fn: () => void) => { fn(); setDirty(true); setError(''); };

  // Load open bills whenever the customer changes.
  useEffect(() => {
    if (!party) { setOpenBills([]); return; }
    let live = true;
    findOpenInvoices(party.id).then((r) => {
      if (!live) return;
      if (r.error) return;
      setOpenBills((r.items as OpenBill[]).sort((a, b) => (a.submittedAt && b.submittedAt ? a.submittedAt.getTime() - b.submittedAt.getTime() : 0)));
    });
    return () => { live = false; };
  }, [party?.id]);

  const amountNum = parseDecimal(amount, places) ?? 0;
  const allocSum = Object.values(allocations).reduce((s, v) => s + (parseDecimal(v, places) ?? 0), 0);
  const unallocated = amountNum - allocSum;
  const overAllocated = unallocated < 0;

  /** FIFO auto-apply: distribute the entered amount across the oldest open bills. */
  const autoApply = () => edit(() => {
    let left = amountNum;
    const next: Record<string, string> = {};
    for (const b of openBills) {
      if (left <= 0) break;
      const take = Math.min(left, b.outstanding);
      next[b.id] = showDecimal(take, places);
      left -= take;
    }
    setAllocations(next);
  });

  const save = (submit: boolean) => start(async () => {
    if (!party) { setError(t('errors.invalid')); return; }
    const state = await savePayment({
      id: payment.id, branchId, partyType: 'customer', partyId: party.id,
      mode, reference: reference || null, receivedAt, amount: amountNum,
      notes: notes || null,
      allocations: Object.entries(allocations)
        .map(([id, v]) => ({ targetType: 'invoice' as const, targetId: id, amount: parseDecimal(v, places) ?? 0 }))
        .filter((a) => a.amount > 0),
    }, submit);
    if (state.error) setError(t(`errors.${state.error}`));
    else {
      toast(t('saved')); setDirty(false);
      if (submit && isNew) router.push('/app/payments');
      else router.refresh();
    }
  });

  const status = t(`billing.status.${payment.status}`);
  const title = payment.number ?? (isNew ? t('payments.new') : t('payments.draft'));
  const canSave = !readOnly && !!party && amountNum > 0 && !overAllocated && receivedAt && (mode !== 'cheque' || reference);

  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.payments'), href: '/app/payments' }, { label: title }]} title={title}
      sidebar={sidebar}
      indicator={<Indicator tone={STATUS_TONE[payment.status]}>{status}</Indicator>}
      actions={
        <>
          {/* not-saved -> draft -> submitted. One button; label matches the next transition. */}
          {!readOnly && isNew && <button className="btn" disabled={!canSave || pending} onClick={() => save(false)}>{t('payments.save')}</button>}
          {!readOnly && !isNew && canSubmit && <button className="btn" disabled={!canSave || pending} onClick={() => save(true)}>{t('payments.submit')}</button>}
          {!readOnly && !isNew && !canSubmit && <button className="btn" disabled={!canSave || pending || !dirty} onClick={() => save(false)}>{t('payments.saveDraft')}</button>}
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="grid gap-4 md:grid-cols-[2fr_3fr]">
        <div className="panel">
          <div className="section">
            <h2>{t('payments.party')}</h2>
            {party ? (
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-900">{party.name}</span>
                {!readOnly && <button aria-label={t('billing.clearCustomer')} className="rounded p-1 hover:bg-neutral-100" onClick={() => edit(() => { setParty(null); setAllocations({}); })}><X size={14} /></button>}
              </div>
            ) : (
              <Suggest<Party> label={t('payments.party')} icon={<UserSearch size={14} />}
                instant={!!customerCatalog}
                search={customerCatalog
                  ? async (q) => { const qs = q.toLowerCase(); return { items: customerCatalog.filter((p) => p.name.toLowerCase().includes(qs) || (p.phone ?? '').toLowerCase().includes(qs)).slice(0, 8) }; }
                  : findCustomers}
                onPick={(p) => edit(() => setParty(p))}
                show={(p) => ({ title: p.name, detail: p.phone ?? '' })} />
            )}
            <p className="text-xs text-neutral-500">{t('payments.hints.party')}</p>
          </div>
          <div className="section">
            <h2>{t('payments.mode')}</h2>
            <Select value={mode} disabled={readOnly} onChange={(v) => edit(() => setMode(v as Mode))}
              options={PAYMENT_MODES.map((m) => ({ value: m, label: t(`payments.modes.${m}`) }))} />
            <p className="text-xs text-neutral-500">{t('payments.hints.mode')}</p>
            <label>{t('payments.reference')}<input className="input" value={reference} readOnly={readOnly} onChange={(e) => edit(() => setReference(e.target.value))} placeholder="e.g. UTR12345" /></label>
            <p className="text-xs text-neutral-500">{t('payments.hints.reference')}</p>
          </div>
          <div className="section">
            <label>{t('payments.receivedAt')}<input type="date" className="input" value={receivedAt} readOnly={readOnly} onChange={(e) => edit(() => setReceivedAt(e.target.value))} /></label>
            <p className="text-xs text-neutral-500">{t('payments.hints.receivedAt')}</p>
            <label>{t('payments.amount')}<input inputMode="decimal" className="input" value={amount} readOnly={readOnly} onChange={(e) => edit(() => setAmount(e.target.value))} /></label>
            <p className="text-xs text-neutral-500">{t('payments.hints.amount')}</p>
            <label>{t('fields.branch')}<Select value={branchId} disabled={readOnly} onChange={(v) => edit(() => setBranchId(v))} options={branches.map((b) => ({ value: b.id, label: b.name }))} /></label>
            <label>{t('payments.notes')}<textarea className="input !h-16" value={notes} readOnly={readOnly} onChange={(e) => edit(() => setNotes(e.target.value))} /></label>
          </div>
        </div>
        <div className="panel">
          <div className="section">
            <h2>{t('payments.allocations')}</h2>
            {!readOnly && <p>{t('payments.allocationsHelp')}</p>}
            {!party && <p className="text-neutral-500">{t('payments.pickCustomer')}</p>}
            {party && !openBills.length && <p className="text-neutral-500">{t('payments.noOpenBills')}</p>}
            {party && openBills.length > 0 && (
              <>
                <table className="w-full text-start">
                  <thead className="text-start text-xs text-neutral-500"><tr>
                    <th className="py-1 text-start font-normal">{t('billing.number')}</th>
                    <th className="py-1 text-end font-normal">{t('payments.outstanding')}</th>
                    <th className="py-1 text-end font-normal">{t('payments.allocate')}</th>
                  </tr></thead>
                  <tbody>
                    {openBills.map((b) => (
                      <tr key={b.id} className="border-t border-neutral-100">
                        <td className="py-1.5"><Link href={`/app/billing/${b.id}`} className="link">{b.number ?? '—'}</Link></td>
                        <td className="py-1.5 text-end font-mono">{money(Number(b.outstanding))}</td>
                        <td className="py-1.5 text-end">
                          <input inputMode="decimal" className="input !mt-0 !h-7 !w-28 text-end" value={allocations[b.id] ?? ''}
                            readOnly={readOnly}
                            onChange={(e) => edit(() => setAllocations({ ...allocations, [b.id]: e.target.value }))} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!readOnly && (
                  <div className="flex items-center justify-between gap-3 pt-2">
                    <button type="button" className="btn-quiet" onClick={autoApply} disabled={amountNum <= 0}>{t('payments.allocationsHelp').split('.')[0]}</button>
                    <div className="text-xs text-neutral-600">
                      <span className={overAllocated ? 'text-red-700' : 'text-neutral-500'}>{t('payments.unallocated')}: </span>
                      <span className={overAllocated ? 'font-medium text-red-700' : 'font-medium text-neutral-900'}>{money(Number(unallocated))}</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {after}
      {readOnly && payment.status === 'submitted' && canSubmit && (
        <ActionForm action={cancelPayment} className="mt-3">
          <input type="hidden" name="id" value={payment.id} />
          <Submit className="btn-danger">{t('payments.cancel')}</Submit>
        </ActionForm>
      )}
      {!readOnly && !isNew && (
        <ActionForm action={deletePayment} className="mt-3">
          <input type="hidden" name="id" value={payment.id} />
          <Submit className="btn-quiet">{t('payments.deleteDraft')}</Submit>
        </ActionForm>
      )}
    </Page>
  );
}
