'use client';

import { ScanBarcode, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type ReactNode } from 'react';
import { saveSalesDoc } from '@/app/actions';
import { Indicator, Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest } from '@/components/suggest';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat, parseDecimal, showDecimal, showPercent } from '@/lib/money';
import { statusTone } from '@/lib/status';
import { billTotals, type Discount } from '@/modules/selling/totals';
import type { SellableItem } from '@/modules/stock';

type Line = { item: SellableItem; qty: string; discount: string; discountType: Discount['discountType'] };
export type DocValues = {
  id: string; kind: 'quotation' | 'order'; number: string | null; status: 'draft' | 'submitted' | 'cancelled'; branchId: string;
  party: string; validTill: string; awaitingApproval?: boolean; discountType: Discount['discountType']; discountValue: number;
  lines: (Discount & { item: SellableItem; qty: number })[];
};

/** Quotation and sales order. `party` is "lead:<id>" or "customer:<id>". */
export function DocForm({ doc, isNew, parties, branches, items, currency, locale, canSave, canSubmit, menu, tabs, after, sidebar }: {
  doc: DocValues; isNew?: boolean; parties: { value: string; label: string }[]; branches: { id: string; name: string }[];
  items: SellableItem[]; currency: string; locale: string; canSave: boolean; canSubmit: boolean;
  menu?: ReactNode; tabs?: ReactNode; after?: ReactNode; sidebar?: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const places = decimals(currency);
  const money = moneyFormat(currency, locale);
  const readOnly = doc.status !== 'draft' || !canSave;
  const shown = (d: Discount) => (d.discountValue ? (d.discountType === 'percent' ? showPercent(d.discountValue) : showDecimal(d.discountValue, places)) : '');
  const [party, setParty] = useState(doc.party);
  const [branchId, setBranchId] = useState(doc.branchId);
  const [validTill, setValidTill] = useState(doc.validTill);
  const [lines, setLines] = useState<Line[]>(() => doc.lines.map((l) => ({ item: l.item, qty: String(l.qty), discountType: l.discountType, discount: shown(l) })));
  const [whole, setWhole] = useState(() => shown(doc));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const edit = (fn: () => void) => { fn(); setDirty(true); setError(''); };

  const read = (value: string, type: Discount['discountType']): Discount | undefined => {
    const n = value.trim() ? parseDecimal(value, type === 'percent' ? 2 : places) : 0;
    return n === undefined ? undefined : { discountType: type, discountValue: n };
  };
  const none: Discount = { discountType: 'percent', discountValue: 0 };
  const parsed = lines.map((l) => ({ qty: parseDecimal(l.qty, 3), discount: read(l.discount, l.discountType) }));
  const wholeDiscount = read(whole, doc.discountType);
  const totals = billTotals(lines.map((l, i) => ({ price: l.item.price, taxRate: l.item.taxRate, qty: (parsed[i]!.qty ?? 0) / 1000, ...(parsed[i]!.discount ?? none) })), wholeDiscount ?? none);

  const add = (item: SellableItem) => edit(() => setLines((all) => {
    if (!all.some((l) => l.item.id === item.id)) return [...all, { item, qty: '1', discountType: 'percent', discount: '' }];
    return all.map((l) => (l.item.id === item.id ? { ...l, qty: String(((parseDecimal(l.qty, 3) ?? 0) + 1000) / 1000) } : l));
  }));
  const change = (id: string, to: Partial<Line>) => edit(() => setLines((all) => all.map((l) => (l.item.id === id ? { ...l, ...to } : l))));

  const save = (submit: boolean) => {
    const [type, partyId] = party.split(':');
    if (!partyId) return setError(t(doc.kind === 'order' ? 'crm.pickCustomer' : 'crm.pickParty'));
    if (!lines.length) return setError(t('billing.addItem'));
    if (!wholeDiscount || parsed.some((p) => !p.qty || !p.discount)) return setError(t('errors.invalid'));
    if (totals.tooMuch) return setError(t('errors.discount'));
    start(async () => {
      const state = await saveSalesDoc({
        id: doc.id, kind: doc.kind, branchId, validTill,
        leadId: type === 'lead' ? partyId : null, customerId: type === 'customer' ? partyId : null,
        ...wholeDiscount, expectedTotal: totals.total,
        lines: lines.map((l, i) => ({ itemId: l.item.id, qty: parsed[i]!.qty! / 1000, ...parsed[i]!.discount! })),
      }, submit);
      if (state.error) return setError(t(`errors.${state.error}`));
      setDirty(false);
      toast(t(state.message === 'pendingApproval' ? 'approvals.sent' : 'saved'));
      if (isNew) router.replace(`${base}/${doc.id}`);
    });
  };

  const base = doc.kind === 'quotation' ? '/app/quotations' : '/app/sales-orders';
  const listName = t(doc.kind === 'quotation' ? 'nav.quotations' : 'nav.salesOrders');
  const title = doc.number ?? (isNew ? t(doc.kind === 'quotation' ? 'crm.newQuotation' : 'crm.newOrder') : t('crm.draft'));
  const unsaved = !readOnly && (isNew || dirty);
  return (
    <Page crumbs={[{ label: t('nav.crm') }, { label: listName, href: base }, { label: title }]} title={title} sidebar={sidebar}
      indicator={<Indicator tone={unsaved ? 'orange' : statusTone(doc.status)}>{unsaved ? t('ui.notSaved') : doc.awaitingApproval ? t('approvals.pending') : t(`billing.status.${doc.status}`)}</Indicator>}
      actions={<>
        {menu}
        {!readOnly && (isNew || dirty || !canSubmit) && <button className="btn" disabled={pending} onClick={() => save(false)}>{t('billing.save')}</button>}
        {!readOnly && !isNew && !dirty && canSubmit && <button className="btn" disabled={pending} onClick={() => save(true)}>{t('crm.submit')}</button>}
      </>}>
      {tabs}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="panel">
        <div className="section">
          <div className="grid gap-3 sm:grid-cols-3">
            <label>{t('crm.party')}
              <Select value={party} disabled={readOnly} className="input !h-8" onChange={(v) => edit(() => setParty(v))}
                options={[{ value: '', label: t(doc.kind === 'order' ? 'crm.pickCustomer' : 'crm.pickParty') }, ...parties]} />
            </label>
            <label>{t('billing.branch')}
              <Select value={branchId} disabled={readOnly} className="input !h-8" onChange={(v) => edit(() => setBranchId(v))} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
            </label>
            {doc.kind === 'quotation' && (
              <label>{t('crm.validTill')}<input type="date" className="input !h-8" value={validTill} readOnly={readOnly} onChange={(e) => edit(() => setValidTill(e.target.value))} /></label>
            )}
          </div>
        </div>
        <div className="section">
          <h2>{t('nav.items')}</h2>
          {!readOnly && (
            <div className="max-w-lg">
              <Suggest instant label={t('billing.scan')} icon={<ScanBarcode size={15} />}
                search={async (q) => { const s = q.toLowerCase(); return { items: items.filter((i) => i.name.toLowerCase().includes(s) || i.sku.toLowerCase().includes(s)).slice(0, 8) }; }}
                onPick={add} show={(i) => ({ title: i.name, detail: `${i.sku} · ${money(i.price)}` })} />
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 [&>th]:px-3 [&>th]:py-2 [&>th]:font-normal">
                  <th className="text-start">{t('billing.item')}</th><th className="text-end">{t('billing.qty')}</th><th className="text-end">{t('billing.rateLabel')}</th>
                  <th className="text-end">{t('billing.discount')} %</th><th className="text-end">{t('billing.tax')}</th><th className="text-end">{t('billing.amount')}</th>{!readOnly && <th aria-label={t('actions.remove')} />}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const sum = totals.lines[i]!;
                  return (
                    <tr key={l.item.id} className="border-b border-neutral-100 tabular-nums last:border-b-0 [&>td]:h-11 [&>td]:px-3">
                      <td><span className="block font-medium text-neutral-900">{l.item.name}</span><span className="text-xs text-neutral-500">{l.item.sku}</span></td>
                      <td className="text-end">{readOnly ? l.qty : <input className="input !mt-0 !w-16 text-end" inputMode="decimal" aria-label={t('billing.qtyOf', { name: l.item.name })} value={l.qty} onChange={(e) => change(l.item.id, { qty: e.target.value })} />}</td>
                      <td className="text-end">{money(l.item.price)}</td>
                      <td className="text-end">
                        {readOnly || l.discountType !== 'percent' ? money(sum.discount) : <input className="input !mt-0 !w-16 text-end" inputMode="decimal" placeholder="0" aria-label={t('billing.discountOf', { name: l.item.name })} value={l.discount} onChange={(e) => change(l.item.id, { discount: e.target.value })} />}
                      </td>
                      <td className="text-end">{showPercent(l.item.taxRate)}%</td>
                      <td className="text-end font-medium text-neutral-900">{money(sum.gross - sum.discount)}</td>
                      {!readOnly && <td className="w-10"><button aria-label={t('billing.removeItem', { name: l.item.name })} className="rounded p-1 hover:bg-neutral-100" onClick={() => edit(() => setLines(lines.filter((x) => x !== l)))}><X size={14} /></button></td>}
                    </tr>
                  );
                })}
                {!lines.length && <tr><td colSpan={7} className="py-10 text-center text-neutral-500">{t('billing.empty')}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="section">
          <dl className="ms-auto grid max-w-xs grid-cols-[1fr_auto] items-center gap-y-2 tabular-nums [&>dd]:text-end [&>dd]:text-neutral-900">
            <dt>{t('billing.subtotal')}</dt><dd>{money(totals.subtotal)}</dd>
            <dt>{t('billing.billDiscount')}{doc.discountType === 'percent' ? ' %' : ''}</dt>
            <dd className="flex items-center justify-end gap-2">
              {!readOnly && <input className="input !mt-0 !w-16 text-end" inputMode="decimal" placeholder="0" aria-label={t('billing.billDiscount')} value={whole} onChange={(e) => edit(() => setWhole(e.target.value))} />}
              <span className="min-w-20">−{money(totals.billDiscount)}</span>
            </dd>
            <dt>{t('billing.tax')}</dt><dd>{money(totals.tax)}</dd>
            <dt className="border-t border-neutral-200 pt-2 text-base font-semibold text-neutral-900">{t('billing.total')}</dt><dd className="border-t border-neutral-200 pt-2 text-base font-semibold">{money(totals.total)}</dd>
          </dl>
        </div>
      </div>
      {after}
    </Page>
  );
}
