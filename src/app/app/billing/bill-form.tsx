'use client';

import { ScanBarcode, UserSearch, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { currentItems, findCustomers, findItems, quickCreateCustomer, quickCreateItem, saveInvoice } from '@/app/actions';
import { Indicator, Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest } from '@/components/suggest';
import { readTender, Tender, type TenderRow } from '@/components/tender';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat, parseDecimal, showDecimal, showPercent } from '@/lib/money';
import { billTotals, type Discount } from '@/modules/selling/totals';
import type { SellableItem } from '@/modules/stock';
import { STATUS_TONE } from './status';

type Typed = { discountType: Discount['discountType']; discount: string };
type Line = Typed & { item: SellableItem; qty: string };
type Customer = { id: string; name: string; phone?: string | null };
export type Bill = {
  awaitingApproval?: boolean; id: string; number: string | null; status: 'draft' | 'submitted' | 'cancelled'; branchId: string; customer: Customer | null; discountType: Discount['discountType']; discountValue: number;
  currency?: string; exchangeRate?: number;
  lines: (Discount & { item: SellableItem; qty: number })[];
};

const COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'HKD'];

export function BillForm({ bill, isNew, branches, currency, locale, date, canSave, canSubmit, canCreate, canReturn, canReceive, before, allowMultiCurrency, baseCurrency, customerCatalog, itemCatalog, menu, after, sidebar }: {
  bill: Bill; isNew?: boolean; branches: { id: string; name: string }[]; currency: string; locale: string; date?: string;
  canSave: boolean; canSubmit: boolean; canCreate: boolean; canReturn?: boolean; canReceive?: boolean; before?: ReactNode; allowMultiCurrency?: boolean; baseCurrency?: string;
  /** Preloaded on page load for instant local search. When present, Suggest skips the network. */
  customerCatalog?: Customer[];
  itemCatalog?: (SellableItem & { barcode?: string | null })[];
  menu?: ReactNode; after?: ReactNode; sidebar?: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const places = decimals(currency);
  const money = moneyFormat(currency, locale);
  const readOnly = bill.status !== 'draft' || !canSave;
  const typed = (d: Discount): Typed => ({ discountType: d.discountType, discount: d.discountValue ? (d.discountType === 'percent' ? showPercent(d.discountValue) : showDecimal(d.discountValue, places)) : '' });

  const [branchId, setBranchId] = useState(bill.branchId);
  const [customer, setCustomer] = useState(bill.customer);
  const [billCurrency, setBillCurrency] = useState(bill.currency ?? currency);
  const [rate, setRate] = useState(String(bill.exchangeRate ?? 1));
  const [lines, setLines] = useState<Line[]>(() => bill.lines.map((l) => ({ item: l.item, qty: String(l.qty), ...typed(l) })));
  const [whole, setWhole] = useState<Typed>(() => typed(bill));
  const [tender, setTender] = useState<TenderRow[]>([{ mode: 'cash', amount: null }]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const edit = (fn: () => void) => { fn(); setDirty(true); setError(''); };

  const read = (d: Typed): Discount | undefined => {
    const value = d.discount.trim() ? parseDecimal(d.discount, d.discountType === 'percent' ? 2 : places) : 0;
    return value === undefined ? undefined : { discountType: d.discountType, discountValue: value };
  };
  const none: Discount = { discountType: 'percent', discountValue: 0 };
  const parsed = lines.map((l) => ({ qty: parseDecimal(l.qty, 3), discount: read(l) }));
  const wholeDiscount = read(whole);
  const totals = billTotals(lines.map((l, i) => ({ price: l.item.price, taxRate: l.item.taxRate, qty: (parsed[i]!.qty ?? 0) / 1000, ...(parsed[i]!.discount ?? none) })), wholeDiscount ?? none);
  const unreadable = !wholeDiscount || parsed.some((p) => !p.qty || !p.discount);

  const add = (item: SellableItem) => edit(() => setLines((all) => {
    const same = all.findIndex((l) => l.item.id === item.id);
    if (same < 0) return [...all, { item, qty: '1', discountType: 'percent', discount: '' }];
    return all.map((l, i) => (i === same ? { ...l, qty: String(((parseDecimal(l.qty, 3) ?? 0) + 1000) / 1000) } : l));
  }));
  const change = (id: string, to: Partial<Line>) => edit(() => setLines((all) => all.map((l) => (l.item.id === id ? { ...l, ...to } : l))));

  // Money can be taken as the bill is issued, in the shop's own currency.
  const receiving = !!canReceive && !readOnly && !isNew && canSubmit && billCurrency === (baseCurrency ?? currency);
  const received = readTender(tender, totals.total, places);
  const credit = totals.total - received.sum;

  const save = (submit: boolean) => {
    if (pending) return;
    if (!lines.length) return setError(t('billing.addItem'));
    if (unreadable) return setError(t('errors.invalid'));
    if (totals.tooMuch) return setError(t('errors.discount'));
    if (submit && receiving) {
      if (received.bad) return setError(t('errors.invalid'));
      if (credit < 0) return setError(t('errors.overReceived'));
      if (credit > 0 && !customer) return setError(t('errors.walkInCredit'));
    }
    start(async () => {
      const state = await saveInvoice({
        id: bill.id, branchId, customerId: customer?.id ?? null, ...wholeDiscount, expectedTotal: totals.total,
        currency: billCurrency, exchangeRate: parseFloat(rate) || 1,
        lines: lines.map((l, i) => ({ itemId: l.item.id, qty: parsed[i]!.qty! / 1000, ...parsed[i]!.discount! })),
        received: submit && receiving ? received.parts : undefined,
      }, submit);
      if (state.error) {
        const base = t(`errors.${state.error}`);
        setError(state.detail ? `${base} — ${state.detail}` : base);
        if (state.error === 'priceChanged') {
          const fresh = await currentItems(lines.map((l) => l.item.id));
          setLines((all) => all.map((l) => ({ ...l, item: fresh.find((f) => f.id === l.item.id) ?? l.item })));
        }
        return;
      }
      setDirty(false);
      setError('');
      toast(t(state.message === 'pendingApproval' ? 'approvals.sent' : submit ? 'billing.issued' : 'saved'));
      if (isNew) router.replace(`/app/billing/${bill.id}`);
    });
  };

  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => {
    if (readOnly) return;
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); latest.current(false); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [readOnly]);

  const discountBox = (value: Typed, label: string, set: (to: Partial<Typed>) => void) => (
    <span className="inline-flex">
      <input className="input !mt-0 !w-16 !rounded-e-none text-end" inputMode="decimal" placeholder="0" aria-label={label} aria-invalid={!read(value)} value={value.discount} onChange={(e) => set({ discount: e.target.value })} />
      <select className="input !mt-0 !w-auto !rounded-s-none !px-1" aria-label={t('billing.discountType', { label })} value={value.discountType} onChange={(e) => set({ discountType: e.target.value as Typed['discountType'], discount: '' })}>
        <option value="percent">%</option><option value="amount">{currency}</option>
      </select>
    </span>
  );

  const title = bill.number ?? t(isNew ? 'billing.new' : 'billing.draft');
  const tone = !readOnly && (isNew || dirty) ? 'orange' : STATUS_TONE[bill.status];
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.billing'), href: '/app/billing' }, { label: title }]} title={title}
      sidebar={sidebar}
      indicator={<Indicator tone={tone}>{!readOnly && (isNew || dirty) ? t('ui.notSaved') : bill.awaitingApproval ? t('approvals.pending') : t(`billing.status.${bill.status}`)}</Indicator>}
      actions={
        <>
          {menu}
          {bill.status === 'submitted' && <Link className="btn-quiet" href={`/print/invoice/${bill.id}`} target="_blank">{t('print.print')}</Link>}
          {bill.status === 'submitted' && canReturn && <Link className="btn-quiet" href={`/app/returns/new?against=${bill.id}`}>{t('returns.create')}</Link>}
          {bill.status !== 'draft' && canCreate && <Link className="btn" href="/app/billing/new">+ {t('billing.new')}</Link>}
          {/* Frappe pattern: Save Draft first; Submit appears only after the draft is persisted. */}
          {/* not-saved -> draft -> submitted. One button; label matches the next transition. */}
          {!readOnly && isNew && <button className="btn" disabled={pending} onClick={() => save(false)}>{t('billing.save')}</button>}
          {!readOnly && !isNew && canSubmit && <button className="btn" disabled={pending} onClick={() => save(true)}>{t('billing.submit')}</button>}
          {!readOnly && !isNew && !canSubmit && <button className="btn" disabled={pending || !dirty} onClick={() => save(false)}>{t('billing.saveDraft')}</button>}
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      {before}
      <div className="panel">
        <div className="section">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs text-neutral-500">{t('billing.customer')}</p>
              {customer || readOnly ? (
                <div className="flex h-8 items-center justify-between rounded-lg bg-neutral-100 px-2.5 text-neutral-900">
                  {customer?.name ?? t('billing.walkIn')}
                  {!readOnly && <button aria-label={t('billing.clearCustomer')} onClick={() => edit(() => setCustomer(null))}><X size={14} /></button>}
                </div>
              ) : (
                <Suggest label={t('billing.findCustomer')} icon={<UserSearch size={14} />}
                  instant={!!customerCatalog}
                  search={customerCatalog
                    ? async (q) => { const qs = q.toLowerCase(); return { items: customerCatalog.filter((c) => c.name.toLowerCase().includes(qs) || (c.phone ?? '').toLowerCase().includes(qs)).slice(0, 8) }; }
                    : findCustomers}
                  onPick={(c) => edit(() => setCustomer(c))} show={(c) => ({ title: c.name, detail: c.phone ?? '' })}
                  createNew={{ label: t('ui.createNewFor', { what: t('nav.customers') }), create: quickCreateCustomer }} />
              )}
            </div>
            <label>{t('billing.branch')}
              <Select value={branchId} disabled={readOnly} onChange={(v) => edit(() => setBranchId(v))}
                className="input !h-8" options={branches.map((b) => ({ value: b.id, label: b.name }))} />
            </label>
            {allowMultiCurrency && baseCurrency && (
              <>
                <label>{t('billing.currency')}
                  <Select value={billCurrency} disabled={readOnly} onChange={(v) => edit(() => { setBillCurrency(v); if (v === baseCurrency) setRate('1'); })}
                    className="input !h-8" options={[baseCurrency, ...COMMON_CURRENCIES.filter((c) => c !== baseCurrency)].map((c) => ({ value: c, label: c }))} />
                </label>
                {billCurrency !== baseCurrency && (
                  <label>{t('billing.rate', { from: billCurrency, to: baseCurrency })}
                    <input inputMode="decimal" className="input !h-8" value={rate} readOnly={readOnly} onChange={(e) => edit(() => setRate(e.target.value))} />
                  </label>
                )}
              </>
            )}
          </div>
          {date && <p className="text-xs text-neutral-500">{date}</p>}
        </div>
        <div className="section">
          <h2>{t('nav.items')}</h2>
          {!readOnly && (
            <div className="max-w-lg">
              <Suggest autoFocus label={t('billing.scan')} icon={<ScanBarcode size={15} />}
                instant={!!itemCatalog}
                search={itemCatalog
                  ? async (q) => {
                      const qs = q.toLowerCase();
                      const code = itemCatalog.find((i) => (i.barcode ?? '').toLowerCase() === qs || i.sku.toLowerCase() === qs);
                      const matches = itemCatalog.filter((i) => i.sku.toLowerCase().includes(qs) || i.name.toLowerCase().includes(qs)).slice(0, 8);
                      return { items: matches, exact: code?.id };
                    }
                  : findItems}
                onPick={add} show={(i) => ({ title: i.name, detail: `${i.sku} · ${money(i.price)}` })}
                createNew={{ label: t('ui.createNewFor', { what: t('nav.items') }), create: (nm) => quickCreateItem(nm, 'sales') }} />
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="cards w-full min-w-[560px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 [&>th]:px-3 [&>th]:py-2 [&>th]:font-normal">
                  <th className="w-10 text-start">#</th><th className="text-start">{t('billing.item')}</th><th className="text-end">{t('billing.qty')}</th><th className="text-end">{t('billing.rateLabel')}</th>
                  <th className="text-end">{t('billing.discount')}</th><th className="text-end">{t('billing.tax')}</th><th className="text-end">{t('billing.amount')}</th>{!readOnly && <th aria-label={t('actions.remove')} />}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const sum = totals.lines[i]!;
                  return (
                    <tr key={l.item.id} className="border-b border-neutral-100 tabular-nums last:border-b-0 [&>td]:h-11 [&>td]:px-2">
                      <td className="text-neutral-500 max-sm:!hidden">{i + 1}</td>
                      <td><div><span className="block font-medium text-neutral-900">{l.item.name}</span><span className="text-xs text-neutral-500">{l.item.sku}</span></div></td>
                      <td data-label={t('billing.qty')} className="whitespace-nowrap text-end">
                        <span>{readOnly ? l.qty : <input className="input !mt-0 !w-16 text-end" inputMode="decimal" aria-label={t('billing.qtyOf', { name: l.item.name })} aria-invalid={!parsed[i]!.qty} value={l.qty} onChange={(e) => change(l.item.id, { qty: e.target.value })} />}
                        <span className="ms-1 text-xs text-neutral-500">{l.item.unit}</span></span>
                      </td>
                      <td data-label={t('billing.rateLabel')} className="text-end">{money(l.item.price)}</td>
                      <td data-label={t('billing.discount')} className="whitespace-nowrap text-end">{readOnly ? money(sum.discount) : discountBox(l, t('billing.discountOf', { name: l.item.name }), (to) => change(l.item.id, to))}</td>
                      <td data-label={t('billing.tax')} className="text-end">{showPercent(l.item.taxRate)}%</td>
                      <td data-label={t('billing.amount')} className="text-end font-medium text-neutral-900">{money(sum.gross - sum.discount)}</td>
                      {!readOnly && <td className="w-10"><button aria-label={t('billing.removeItem', { name: l.item.name })} className="rounded p-1 hover:bg-neutral-100" onClick={() => edit(() => setLines(lines.filter((x) => x !== l)))}><X size={14} /></button></td>}
                    </tr>
                  );
                })}
                {!lines.length && <tr><td colSpan={8} className="py-10 text-center text-neutral-500">{t('billing.empty')}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="section">
          <dl className="ms-auto grid max-w-xs grid-cols-[1fr_auto] items-center gap-y-2 tabular-nums [&>dd]:text-end [&>dd]:text-neutral-900">
            <dt>{t('billing.subtotal')}</dt><dd>{money(totals.subtotal)}</dd>
            {totals.lineDiscount > 0 && <><dt>{t('billing.itemDiscounts')}</dt><dd>−{money(totals.lineDiscount)}</dd></>}
            <dt>{t('billing.billDiscount')}</dt>
            <dd className="flex items-center justify-end gap-2">{!readOnly && discountBox(whole, t('billing.billDiscount'), (to) => edit(() => setWhole({ ...whole, ...to })))}<span className="min-w-20">−{money(totals.billDiscount)}</span></dd>
            <dt>{t('billing.tax')}</dt><dd>{money(totals.tax)}</dd>
            <dt className="border-t border-neutral-200 pt-2 text-base font-semibold text-neutral-900">{t('billing.total')}</dt><dd className="border-t border-neutral-200 pt-2 text-base font-semibold" aria-live="polite">{money(totals.total)}</dd>
          </dl>
        </div>
        {receiving && (
          <div className="section">
            <div className="ms-auto max-w-sm space-y-2">
              <h2>{t('payments.receivedNow')}</h2>
              <Tender rows={tender} onChange={setTender} total={totals.total} places={places} />
              <p className={`flex justify-between tabular-nums ${credit ? 'font-medium text-red-700' : 'text-neutral-500'}`} aria-live="polite">
                <span>{t(credit < 0 ? 'payments.extra' : 'payments.udhaar')}</span><span>{money(Math.abs(credit))}</span>
              </p>
            </div>
          </div>
        )}
      </div>
      {after}
    </Page>
  );
}
