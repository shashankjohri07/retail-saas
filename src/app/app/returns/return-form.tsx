'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { saveReturn } from '@/app/actions';
import { Page } from '@/components/page';
import { toast } from '@/components/toaster';
import { decimals, moneyFormat, parseDecimal, showDecimal } from '@/lib/money';

type Prepared = {
  invoice: { id: string; number: string | null; branchId: string; customerId: string | null; currency: string; total: number };
  lines: { invoiceLineId: string; itemId: string; name: string; sku: string; unit: string; price: number; taxRate: number;
    originalQty: number; returnedQty: number; maxReturnable: number; lineTotal: number; isStockItem: boolean }[];
};

export function ReturnForm({ id, prepared, currency, locale, hasEligible }: {
  id: string; prepared: Prepared; currency: string; locale: string; hasEligible: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const places = decimals(currency);
  const money = moneyFormat(currency, locale);
  const [qtys, setQtys] = useState<Record<string, string>>(() =>
    Object.fromEntries(prepared.lines.filter((l) => l.maxReturnable > 0).map((l) => [l.invoiceLineId, showDecimal(l.maxReturnable * 1000, 3)])),
  );
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  const change = (lineId: string, value: string) => { setQtys({ ...qtys, [lineId]: value }); setError(''); };

  const parsed = prepared.lines.map((l) => {
    const q = parseDecimal(qtys[l.invoiceLineId] ?? '', 3) ?? 0;
    const qty = q / 1000;
    const prorated = l.originalQty > 0 ? Math.round(l.lineTotal * (qty / l.originalQty)) : 0;
    return { ...l, qty, prorated };
  });
  const total = parsed.reduce((s, l) => s + l.prorated, 0);
  const anySelected = parsed.some((l) => l.qty > 0);
  const anyOver = parsed.some((l) => l.qty > l.maxReturnable + 1e-9);
  const canSubmit = hasEligible && anySelected && !anyOver;

  const submit = () => start(async () => {
    const lines = parsed.filter((l) => l.qty > 0).map((l) => ({ invoiceLineId: l.invoiceLineId, qty: l.qty }));
    const state = await saveReturn({ id, invoiceId: prepared.invoice.id, reason: reason || null, lines });
    if (state.error) setError(t(`errors.${state.error}`));
    else { toast(t('saved')); router.push('/app/returns'); }
  });

  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.returns'), href: '/app/returns' }, { label: t('returns.new') }]} title={t('returns.new')}
      actions={<button className="btn" disabled={!canSubmit || pending} onClick={submit}>{t('returns.submit')}</button>}>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="panel">
        <div className="section">
          <h2>{t('returns.against')}</h2>
          <p><Link className="link" href={`/app/billing/${prepared.invoice.id}`}>{prepared.invoice.number}</Link> · {money(prepared.invoice.total)}</p>
        </div>
        <div className="section">
          <h2>{t('returns.pickLines')}</h2>
          {!hasEligible && <p className="text-neutral-500">{t('returns.noneEligible')}</p>}
          {hasEligible && (
            <table className="w-full text-start">
              <thead className="text-start text-xs text-neutral-500"><tr>
                <th className="py-1 text-start font-normal">{t('billing.item')}</th>
                <th className="py-1 text-end font-normal">{t('returns.originalQty')}</th>
                <th className="py-1 text-end font-normal">{t('returns.returnedQty')}</th>
                <th className="py-1 text-end font-normal">{t('returns.returnQty')}</th>
                <th className="py-1 text-end font-normal">{t('billing.total')}</th>
              </tr></thead>
              <tbody>
                {parsed.map((l) => {
                  const over = l.qty > l.maxReturnable + 1e-9;
                  return (
                    <tr key={l.invoiceLineId} className="border-t border-neutral-100">
                      <td className="py-1.5">{l.name}<span className="ms-2 text-xs text-neutral-500">{l.sku}</span></td>
                      <td className="py-1.5 text-end font-mono">{l.originalQty} {l.unit}</td>
                      <td className="py-1.5 text-end font-mono text-neutral-500">{l.returnedQty || ''}</td>
                      <td className="py-1.5 text-end">
                        <input inputMode="decimal" disabled={l.maxReturnable === 0} value={qtys[l.invoiceLineId] ?? ''}
                          onChange={(e) => change(l.invoiceLineId, e.target.value)}
                          className={`input !mt-0 !h-7 !w-24 text-end ${over ? '!border-red-500' : ''}`} />
                      </td>
                      <td className="py-1.5 text-end font-mono">{money(l.prorated)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-neutral-200 font-medium">
                <tr><td className="pt-2" colSpan={4}>{t('returns.total')}</td><td className="pt-2 text-end font-mono">{money(total)}</td></tr>
              </tfoot>
            </table>
          )}
        </div>
        <div className="section">
          <label>{t('returns.reason')}<textarea className="input !h-16" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <p className="text-xs text-neutral-500">{t('returns.reasonHelp')}</p>
        </div>
      </div>
    </Page>
  );
}
