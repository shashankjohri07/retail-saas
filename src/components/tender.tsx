'use client';

import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Select } from '@/components/select';
import { parseDecimal, showDecimal } from '@/lib/money';

const MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;
/** `amount: null` means "whatever is left of the total", so the usual full payment needs no typing. */
export type TenderRow = { mode: (typeof MODES)[number]; amount: string | null };

export function readTender(rows: TenderRow[], total: number, places: number) {
  const typed = rows.reduce((s, r) => s + (r.amount === null ? 0 : parseDecimal(r.amount || '0', places) ?? 0), 0);
  const values = rows.map((r) => (r.amount === null ? Math.max(0, total - typed) : parseDecimal(r.amount || '0', places)));
  return {
    bad: values.some((v) => v === undefined),
    sum: values.reduce<number>((s, v) => s + (v ?? 0), 0),
    parts: rows.map((r, i) => ({ mode: r.mode, amount: values[i] ?? 0 })).filter((r) => r.amount > 0),
  };
}

/** One row per way the money was paid. */
export function Tender({ rows, onChange, total = 0, places, disabled }: {
  rows: TenderRow[]; onChange: (rows: TenderRow[]) => void; total?: number; places: number; disabled?: boolean;
}) {
  const t = useTranslations();
  const set = (at: number, to: Partial<TenderRow>) => onChange(rows.map((r, i) => (i === at ? { ...r, ...to } : r)));
  const shown = (r: TenderRow) => r.amount ?? showDecimal(Math.max(0, total - readTender(rows.filter((x) => x.amount !== null), total, places).sum), places);
  const add = () => {
    const mode = MODES.find((m) => !rows.some((r) => r.mode === m)) ?? 'cash';
    // Only one row may follow the total; the older one keeps what it shows now.
    onChange([...rows.map((r) => ({ ...r, amount: r.amount ?? (total ? shown(r) : '') })), { mode, amount: total ? null : '' }]);
  };
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <Select className="input !mt-0 !w-36" value={r.mode} disabled={disabled} onChange={(v) => set(i, { mode: v as TenderRow['mode'] })}
            options={MODES.map((m) => ({ value: m, label: t(`payments.modes.${m}`) }))} />
          <input className="input !mt-0 flex-1 text-end" inputMode="decimal" aria-label={t('payments.amountBy', { mode: t(`payments.modes.${r.mode}`) })}
            value={shown(r)} readOnly={disabled} onChange={(e) => set(i, { amount: e.target.value })} />
          {!disabled && rows.length > 1 && <button type="button" aria-label={t('actions.remove')} className="rounded p-1 hover:bg-neutral-100" onClick={() => onChange(rows.filter((_, x) => x !== i))}><X size={14} /></button>}
        </div>
      ))}
      {!disabled && rows.length < MODES.length && (
        <button type="button" className="btn-quiet" onClick={add}><Plus size={13} aria-hidden /> {t('payments.addMode')}</button>
      )}
    </div>
  );
}
