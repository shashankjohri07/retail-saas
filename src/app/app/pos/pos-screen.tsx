'use client';

import { Minus, Plus, ScanBarcode, Trash2, UserSearch, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { findCustomers, quickCreateItem, saveInvoice } from '@/app/actions';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest } from '@/components/suggest';
import { readTender, Tender, type TenderRow } from '@/components/tender';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat } from '@/lib/money';
import { newId } from '@/lib/id';
import { billTotals } from '@/modules/selling/totals';

type CatalogItem = { id: string; name: string; sku: string; unit: string; price: number; taxRate: number; barcode: string | null };
type Customer = { id: string; name: string };
type Line = { item: CatalogItem; qty: number };

/** Walk-in-till style single-screen POS. Entire sellable catalog is preloaded
 *  server-side so every barcode scan resolves locally — zero network per add. */
export function PosScreen({ catalog, branches, currency, locale, canReceive }: {
  catalog: CatalogItem[]; branches: { id: string; name: string }[]; currency: string; locale: string; canReceive: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const money = moneyFormat(currency, locale);
  const places = decimals(currency);

  const [branchId, setBranchId] = useState(branches[0]!.id);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState('');
  const [tender, setTender] = useState<TenderRow[]>([{ mode: 'cash', amount: null }]);
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const scanner = useRef<HTMLInputElement>(null);

  // Local lookup indexes built once per catalog change.
  const index = useMemo(() => {
    const byCode = new Map<string, CatalogItem>();
    const byName: CatalogItem[] = catalog;
    for (const it of catalog) {
      if (it.barcode) byCode.set(it.barcode.toLowerCase(), it);
      byCode.set(it.sku.toLowerCase(), it);
    }
    return { byCode, byName };
  }, [catalog]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const exact = index.byCode.get(q);
    const starts = index.byName.filter((i) => i.sku.toLowerCase().startsWith(q) || i.name.toLowerCase().startsWith(q)).slice(0, 7);
    const contains = index.byName.filter((i) => i.name.toLowerCase().includes(q) && !starts.includes(i)).slice(0, 7 - starts.length);
    const all = [...(exact ? [exact] : []), ...starts, ...contains];
    return Array.from(new Map(all.map((i) => [i.id, i])).values()).slice(0, 8);
  }, [query, index]);

  // Focus the scanner on mount and after every add so the next barcode works instantly.
  useEffect(() => { scanner.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); scanner.current?.focus(); }
      if (e.key === 'Escape') { setQuery(''); scanner.current?.blur(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const add = (item: CatalogItem) => {
    setLines((cur) => {
      const same = cur.findIndex((l) => l.item.id === item.id);
      if (same >= 0) return cur.map((l, i) => (i === same ? { ...l, qty: l.qty + 1 } : l));
      return [...cur, { item, qty: 1 }];
    });
    setQuery('');
    scanner.current?.focus();
  };

  const createItem = async () => {
    const nm = query.trim();
    if (!nm) return;
    const res = await quickCreateItem(nm, 'sales');
    if ('error' in res) { toast(res.error === 'duplicate' ? t('errors.itemDuplicate') : t('errors.invalid'), true); return; }
    add(res);
  };
  const exactMatch = index.byCode.get(query.trim().toLowerCase());
  const showCreate = query.trim().length > 0 && !exactMatch;

  const onScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = query.trim().toLowerCase();
    if (!q) return;
    // 1. Barcode/SKU exact match — preferred (scanner path).
    const exact = index.byCode.get(q);
    if (exact) return add(exact);
    // 2. Single name match — add it.
    if (matches.length === 1 && matches[0]) return add(matches[0]);
    // Else: leave the dropdown open for a click.
  };

  const totals = billTotals(lines.map((l) => ({ price: l.item.price, taxRate: l.item.taxRate, qty: l.qty, discountType: 'percent' as const, discountValue: 0 })), { discountType: 'percent', discountValue: 0 });
  const received = readTender(tender, totals.total, places);
  const credit = totals.total - received.sum;
  const canFinish = lines.length > 0 && !pending;

  const finish = () => start(async () => {
    if (canReceive) {
      if (received.bad) return setError(t('errors.invalid'));
      if (credit < 0) return setError(t('errors.overReceived'));
      if (credit > 0 && !customer) return setError(t('errors.walkInCredit'));
    }
    const id = newId();
    const state = await saveInvoice({
      id, branchId, customerId: customer?.id ?? null,
      discountType: 'percent', discountValue: 0,
      lines: lines.map((l) => ({ itemId: l.item.id, qty: l.qty, discountType: 'percent', discountValue: 0 })),
      expectedTotal: totals.total,
      received: canReceive ? received.parts : undefined,
    }, true);
    if (state.error) setError(t(`errors.${state.error}`));
    else {
      toast(t(state.message === 'pendingApproval' ? 'approvals.sent' : 'billing.issued'));
      setLines([]); setCustomer(null); setTender([{ mode: 'cash', amount: null }]); setError('');
      // Offer print in a new tab via toast action? For now, redirect to the new bill.
      router.refresh();
      scanner.current?.focus();
    }
  });

  const setQty = (id: string, q: number) => setLines((cur) => cur.map((l) => (l.item.id === id ? { ...l, qty: Math.max(0.001, q) } : l)).filter((l) => l.qty > 0));
  const remove = (id: string) => setLines((cur) => cur.filter((l) => l.item.id !== id));

  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('pos.title') }]} title={t('pos.title')}
      actions={
        <>
          <Select className="input !h-8 !w-auto !min-w-32" value={branchId} onChange={(v) => setBranchId(v)}
            options={branches.map((b) => ({ value: b.id, label: b.name }))} />
          <button className="btn" disabled={!canFinish} onClick={finish} title={`${t('pos.finish')} (F9)`}>{t('pos.finish')} · {money(totals.total)}</button>
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <section className="panel">
          <div className="section">
            <h2 className="flex items-center gap-2"><ScanBarcode size={16} />{t('pos.scan')}</h2>
            <div className="relative">
              <input ref={scanner} className="input !h-11 !text-[16px]" autoFocus placeholder={t('pos.scanPlaceholder')}
                value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onScan}
                onBlur={() => setTimeout(() => setQuery(''), 150)} />
              {(matches.length > 0 || showCreate) && (
                <div className="menu inset-x-0 !top-12">
                  {matches.map((m) => (
                    <button key={m.id} className="menu-item flex-wrap"
                      onMouseDown={(e) => { e.preventDefault(); add(m); }}>
                      <span className="flex-1">{m.name}</span>
                      <span className="text-xs text-neutral-500">{m.sku}</span>
                      <span className="ms-auto font-mono text-neutral-700">{money(m.price)}</span>
                    </button>
                  ))}
                  {showCreate && (
                    <button type="button" className="menu-item w-full border-t border-neutral-100 text-neutral-700 font-medium"
                      onMouseDown={(e) => { e.preventDefault(); void createItem(); }}>
                      <Plus size={13} className="text-neutral-500" aria-hidden />
                      {t('ui.createNewFor', { what: t('nav.items') })}: &ldquo;{query.trim()}&rdquo;
                    </button>
                  )}
                </div>
              )}
            </div>
            <p className="text-xs text-neutral-500">{t('pos.tip')}</p>
          </div>
          <div className="section">
            <table className="w-full text-sm">
              <thead className="text-xs text-neutral-500"><tr>
                <th className="py-1 text-start font-normal">{t('billing.item')}</th>
                <th className="py-1 text-end font-normal">{t('billing.qty')}</th>
                <th className="py-1 text-end font-normal">{t('billing.price')}</th>
                <th className="py-1 text-end font-normal">{t('billing.amount')}</th>
                <th className="py-1 w-10" />
              </tr></thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-neutral-500">{t('pos.empty')}</td></tr>}
                {lines.map((l) => (
                  <tr key={l.item.id} className="border-t border-neutral-100">
                    <td className="py-1.5">{l.item.name}<span className="ms-2 text-xs text-neutral-500">{l.item.sku}</span></td>
                    <td className="py-1.5 text-end">
                      <span className="inline-flex items-center gap-1">
                        <button className="rounded p-1 hover:bg-neutral-100" onClick={() => setQty(l.item.id, l.qty - 1)} aria-label="-"><Minus size={13} /></button>
                        <input inputMode="decimal" className="input !mt-0 !h-7 !w-16 text-center" value={l.qty} onChange={(e) => setQty(l.item.id, parseFloat(e.target.value) || 0)} />
                        <button className="rounded p-1 hover:bg-neutral-100" onClick={() => setQty(l.item.id, l.qty + 1)} aria-label="+"><Plus size={13} /></button>
                      </span>
                    </td>
                    <td className="py-1.5 text-end font-mono">{money(l.item.price)}</td>
                    <td className="py-1.5 text-end font-mono">{money(Math.round(l.item.price * l.qty))}</td>
                    <td className="py-1.5 text-end"><button className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-red-700" onClick={() => remove(l.item.id)} aria-label={t('actions.remove')}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <div className="section">
            <h2>{t('nav.customers')}</h2>
            {customer ? (
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-900">{customer.name}</span>
                <button aria-label={t('billing.clearCustomer')} className="rounded p-1 hover:bg-neutral-100" onClick={() => setCustomer(null)}><X size={14} /></button>
              </div>
            ) : (
              <Suggest<Customer> label={t('nav.customers')} icon={<UserSearch size={14} />} search={findCustomers}
                onPick={(c) => setCustomer(c)} show={(c) => ({ title: c.name, detail: '' })} />
            )}
            <p className="text-xs text-neutral-500">{t('pos.customerOptional')}</p>
          </div>
          <div className="section">
            <h2>{t('billing.summary')}</h2>
            <table className="w-full text-sm">
              <tbody>
                <tr><td className="py-1">{t('billing.subtotal')}</td><td className="py-1 text-end font-mono">{money(totals.subtotal)}</td></tr>
                {totals.tax > 0 && <tr><td className="py-1">{t('billing.tax')}</td><td className="py-1 text-end font-mono">{money(totals.tax)}</td></tr>}
                <tr className="border-t border-neutral-200 text-lg font-semibold"><td className="pt-2">{t('billing.total')}</td><td className="pt-2 text-end font-mono">{money(totals.total)}</td></tr>
              </tbody>
            </table>
            {lines.length > 0 && canReceive && (
              <div className="space-y-2">
                <p className="text-xs text-neutral-500">{t('payments.receivedNow')}</p>
                <Tender rows={tender} onChange={setTender} total={totals.total} places={places} />
                <p className={`flex justify-between tabular-nums ${credit ? 'font-medium text-red-700' : 'text-neutral-500'}`} aria-live="polite">
                  <span>{t(credit < 0 ? 'payments.extra' : 'payments.udhaar')}</span><span>{money(Math.abs(credit))}</span>
                </p>
              </div>
            )}
            {lines.length > 0 && (
              <button className="btn w-full !h-10 !text-[15px]" disabled={!canFinish} onClick={finish}>
                {pending ? '...' : `${t('pos.finish')} · ${money(totals.total)}`}
              </button>
            )}
            <p className="text-xs text-neutral-500">{t('pos.shortcuts')}</p>
          </div>
        </section>
      </div>
    </Page>
  );
}
