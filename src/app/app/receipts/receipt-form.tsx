'use client';

import { ScanBarcode, UserSearch, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { findPurchaseItems, findSuppliers, quickCreateItem, quickCreateSupplier, saveReceipt } from '@/app/actions';
import { Indicator, Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest } from '@/components/suggest';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat, parseDecimal, showDecimal, showPercent } from '@/lib/money';
import type { SellableItem } from '@/modules/stock';
import { STATUS_TONE } from '../billing/status';

type Line = { item: SellableItem; qty: string; rate: string };
type Supplier = { id: string; name: string; phone?: string | null };
export type Receipt = {
  id: string; number: string | null; status: 'draft' | 'submitted' | 'cancelled'; branchId: string; supplier: Supplier;
  lines: { item: SellableItem; qty: number }[];
};

export function ReceiptForm({ receipt, isNew, branches, currency, locale, date, canSave, canSubmit, canCreate, supplierCatalog, itemCatalog, menu, after, sidebar }: {
  receipt: Receipt; isNew?: boolean; branches: { id: string; name: string }[]; currency: string; locale: string; date?: string;
  canSave: boolean; canSubmit: boolean; canCreate: boolean;
  supplierCatalog?: Supplier[];
  itemCatalog?: SellableItem[];
  menu?: ReactNode; after?: ReactNode; sidebar?: ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const places = decimals(currency);
  const money = moneyFormat(currency, locale);
  const readOnly = receipt.status !== 'draft' || !canSave;

  const [branchId, setBranchId] = useState(receipt.branchId);
  const [supplier, setSupplier] = useState<Supplier | null>(receipt.supplier.id ? receipt.supplier : null);
  const [lines, setLines] = useState<Line[]>(() => receipt.lines.map((l) => ({ item: l.item, qty: String(l.qty), rate: showDecimal(l.item.price, places) })));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const edit = (fn: () => void) => { fn(); setDirty(true); setError(''); };

  const parsed = lines.map((l) => ({
    qty: parseDecimal(l.qty, 3),
    rate: parseDecimal(l.rate.trim() || '0', places),
  }));
  const rows = parsed.map((p, i) => {
    const qty = (p.qty ?? 0) / 1000;
    const rate = p.rate ?? 0;
    const gross = Math.round(rate * qty);
    const tax = Math.round((gross * lines[i]!.item.taxRate) / 10_000);
    return { gross, tax, total: gross + tax };
  });
  const subtotal = rows.reduce((s, r) => s + r.gross, 0);
  const taxTotal = rows.reduce((s, r) => s + r.tax, 0);
  const total = subtotal + taxTotal;
  const unreadable = parsed.some((p) => !p.qty || p.rate === undefined);

  const add = (item: SellableItem) => edit(() => setLines((all) => {
    const same = all.findIndex((l) => l.item.id === item.id);
    if (same < 0) return [...all, { item, qty: '1', rate: showDecimal(item.price, places) }];
    return all.map((l, i) => (i === same ? { ...l, qty: String(((parseDecimal(l.qty, 3) ?? 0) + 1000) / 1000) } : l));
  }));
  const change = (id: string, to: Partial<Line>) => edit(() => setLines((all) => all.map((l) => (l.item.id === id ? { ...l, ...to } : l))));

  const save = (submit: boolean) => {
    if (pending) return;
    if (!supplier) return setError(t('receipts.pickSupplier'));
    if (!lines.length) return setError(t('billing.addItem'));
    if (unreadable) return setError(t('errors.invalid'));
    start(async () => {
      const state = await saveReceipt({
        id: receipt.id, branchId, supplierId: supplier.id, expectedTotal: total,
        lines: lines.map((l, i) => ({ itemId: l.item.id, qty: parsed[i]!.qty! / 1000, rate: parsed[i]!.rate!, taxRate: l.item.taxRate })),
      }, submit);
      if (state.error) {
        const base = t(`errors.${state.error}`);
        setError(state.detail ? `${base} — ${state.detail}` : base);
        return;
      }
      setDirty(false);
      setError('');
      toast(t(submit ? 'receipts.received' : 'saved'));
      if (isNew) router.replace(`/app/receipts/${receipt.id}`);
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

  const title = receipt.number ?? t(isNew ? 'receipts.new' : 'receipts.draft');
  const tone = !readOnly && (isNew || dirty) ? 'orange' : STATUS_TONE[receipt.status];
  return (
    <Page crumbs={[{ label: t('nav.buying') }, { label: t('nav.receipts'), href: '/app/receipts' }, { label: title }]} title={title}
      sidebar={sidebar}
      indicator={<Indicator tone={tone}>{!readOnly && (isNew || dirty) ? t('ui.notSaved') : t(`billing.status.${receipt.status}`)}</Indicator>}
      actions={
        <>
          {menu}
          {receipt.status === 'submitted' && <Link className="btn-quiet" href={`/print/receipt/${receipt.id}`} target="_blank">{t('print.print')}</Link>}
          {receipt.status !== 'draft' && canCreate && <Link className="btn" href="/app/receipts/new">+ {t('receipts.new')}</Link>}
          {/* not-saved -> draft -> received. One button; label matches the next transition. */}
          {!readOnly && isNew && <button className="btn" disabled={pending} onClick={() => save(false)}>{t('billing.save')}</button>}
          {!readOnly && !isNew && canSubmit && <button className="btn" disabled={pending} onClick={() => save(true)}>{t('receipts.receive')}</button>}
          {!readOnly && !isNew && !canSubmit && <button className="btn" disabled={pending || !dirty} onClick={() => save(false)}>{t('billing.saveDraft')}</button>}
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="panel">
        <div className="section">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs text-neutral-500">{t('receipts.supplier')}</p>
              {supplier || readOnly ? (
                <div className="flex h-8 items-center justify-between rounded-lg bg-neutral-100 px-2.5 text-neutral-900">
                  {supplier?.name ?? '—'}
                  {!readOnly && <button aria-label={t('receipts.clearSupplier')} onClick={() => edit(() => setSupplier(null))}><X size={14} /></button>}
                </div>
              ) : (
                <Suggest label={t('receipts.findSupplier')} icon={<UserSearch size={14} />}
                  instant={!!supplierCatalog}
                  search={supplierCatalog
                    ? async (q) => { const qs = q.toLowerCase(); return { items: supplierCatalog.filter((s) => s.name.toLowerCase().includes(qs) || (s.phone ?? '').toLowerCase().includes(qs)).slice(0, 8) }; }
                    : findSuppliers}
                  onPick={(s) => edit(() => setSupplier(s))} show={(s) => ({ title: s.name, detail: s.phone ?? '' })}
                  createNew={{ label: t('ui.createNewFor', { what: t('nav.suppliers') }), create: quickCreateSupplier }} />
              )}
            </div>
            <label>{t('billing.branch')}
              <Select value={branchId} disabled={readOnly} onChange={(v) => edit(() => setBranchId(v))}
                className="input !h-8" options={branches.map((b) => ({ value: b.id, label: b.name }))} />
            </label>
          </div>
          {date && <p className="text-xs text-neutral-500">{date}</p>}
        </div>
        <div className="section">
          <h2>{t('nav.items')}</h2>
          {!readOnly && (
            <div className="max-w-lg">
              <Suggest autoFocus label={t('receipts.scan')} icon={<ScanBarcode size={15} />}
                instant={!!itemCatalog}
                search={itemCatalog
                  ? async (q) => {
                      const qs = q.toLowerCase();
                      const matches = itemCatalog.filter((i) => i.sku.toLowerCase().includes(qs) || i.name.toLowerCase().includes(qs)).slice(0, 8);
                      return { items: matches };
                    }
                  : findPurchaseItems}
                onPick={add} show={(i) => ({ title: i.name, detail: `${i.sku} · ${money(i.price)}` })}
                createNew={{ label: t('ui.createNewFor', { what: t('nav.items') }), create: (nm) => quickCreateItem(nm, 'purchase') }} />
            </div>
          )}
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 [&>th]:px-3 [&>th]:py-2 [&>th]:font-normal">
                  <th className="w-10 text-start">#</th><th className="text-start">{t('billing.item')}</th><th className="text-end">{t('billing.qty')}</th>
                  <th className="text-end">{t('receipts.rate')}</th><th className="text-end">{t('billing.tax')}</th><th className="text-end">{t('billing.amount')}</th>{!readOnly && <th aria-label={t('actions.remove')} />}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const row = rows[i]!;
                  return (
                    <tr key={l.item.id} className="border-b border-neutral-100 tabular-nums last:border-b-0 [&>td]:h-11 [&>td]:px-3">
                      <td className="text-neutral-500">{i + 1}</td>
                      <td><span className="block font-medium text-neutral-900">{l.item.name}</span><span className="text-xs text-neutral-500">{l.item.sku}</span></td>
                      <td className="whitespace-nowrap text-end">
                        {readOnly ? l.qty : <input className="input !mt-0 !w-16 text-end" inputMode="decimal" aria-label={t('billing.qtyOf', { name: l.item.name })} aria-invalid={!parsed[i]!.qty} value={l.qty} onChange={(e) => change(l.item.id, { qty: e.target.value })} />}
                        <span className="ms-1 text-xs text-neutral-500">{l.item.unit}</span>
                      </td>
                      <td className="text-end">
                        {readOnly ? money(l.item.price) : <input className="input !mt-0 !w-24 text-end" inputMode="decimal" aria-label={t('receipts.rateOf', { name: l.item.name })} aria-invalid={parsed[i]!.rate === undefined} value={l.rate} onChange={(e) => change(l.item.id, { rate: e.target.value })} />}
                      </td>
                      <td className="text-end">{showPercent(l.item.taxRate)}%</td>
                      <td className="text-end font-medium text-neutral-900">{money(row.total)}</td>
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
            <dt>{t('billing.subtotal')}</dt><dd>{money(subtotal)}</dd>
            <dt>{t('billing.tax')}</dt><dd>{money(taxTotal)}</dd>
            <dt className="border-t border-neutral-200 pt-2 text-base font-semibold text-neutral-900">{t('billing.total')}</dt><dd className="border-t border-neutral-200 pt-2 text-base font-semibold" aria-live="polite">{money(total)}</dd>
          </dl>
        </div>
      </div>
      {after}
    </Page>
  );
}
