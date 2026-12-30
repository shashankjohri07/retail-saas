'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState, useTransition } from 'react';
import { uploadRecords } from '@/app/actions';
import { Page } from '@/components/page';
import { toast } from '@/components/toaster';
import type { UploadResult, UploadRules } from '@/modules/platform';
import { parseCsv } from '@/modules/platform/upload';
import type { UploadType } from '@/modules/uploads';

const LIST = {
  item: { href: '/app/items', nav: 'items' },
  customer: { href: '/app/customers', nav: 'customers' },
  supplier: { href: '/app/suppliers', nav: 'suppliers' },
  branch: { href: '/app/branches', nav: 'branches' },
} as const;
const SAMPLE: Record<UploadType, string> = {
  item: 'SKU-001,Milk 1L,8901234567890,Nos,60.00,5',
  customer: 'Asha Verma,individual,9876543210,,,,',
  supplier: 'Reliable Foods Pvt Ltd,company,9876500000,sales@reliable.in,,,',
  branch: 'Main store,store',
};
const MAX_BYTES = 900_000;
const SKIP = '';

/** Match by lowercasing and stripping non-alphanumerics, so "GST No" and "gst_no" both hit "gstNo". */
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const autoMap = (csvHeaders: string[], targets: string[]): string[] =>
  csvHeaders.map((h) => targets.find((t) => normalize(t) === normalize(h)) ?? SKIP);

/** Rewrite the file with mapped headers + mapped columns only. Keeps empty trailing cells so the
 *  server parser still sees a full row. Rows the user mapped to nothing are left out. */
function remap(csv: string, csvHeaders: string[], mapping: string[]): string {
  const rows = parseCsv(csv);
  const keep = mapping.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  const kept = mapping.filter(Boolean);
  const out = [kept, ...rows.slice(1).map((r) => keep.map((i) => r[i] ?? ''))];
  return out.map((row) => row.map((cell) => /[",\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(',')).join('\n');
  // csvHeaders param kept so callers signal intent; the first row of `rows` is identical to it.
  void csvHeaders;
}

export function UploadForm({ type, columns, canUpdate }: { type: UploadType; columns: string[]; canUpdate: boolean }) {
  const t = useTranslations();
  const [csv, setCsv] = useState('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<string[]>([]);
  const [rules, setRules] = useState<UploadRules>({ existing: 'skip', errors: 'stop' });
  const [result, setResult] = useState<UploadResult>();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const reset = () => { setResult(undefined); setError(''); };

  const choose = async (file?: File) => {
    reset();
    setCsv(''); setCsvHeaders([]); setMapping([]);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError(t('errors.uploadSize'));
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const [head = []] = parseCsv(text);
      setCsv(text);
      setCsvHeaders(head);
      setMapping(autoMap(head, columns));
    } catch {
      setError(t('upload.encoding'));
    }
  };

  const mappedCount = useMemo(() => mapping.filter(Boolean).length, [mapping]);
  const missingRequired = useMemo(() => {
    if (!csvHeaders.length) return [];
    const mapped = new Set(mapping.filter(Boolean));
    return columns.filter((c) => c === 'name' && !mapped.has(c)); // only 'name' is universally required
  }, [mapping, columns, csvHeaders.length]);
  const duplicates = useMemo(() => {
    const counts = new Map<string, number>();
    mapping.filter(Boolean).forEach((m) => counts.set(m, (counts.get(m) ?? 0) + 1));
    return [...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  }, [mapping]);
  const canSend = csv && mappedCount > 0 && !missingRequired.length && !duplicates.length;

  const send = (write: boolean) => start(async () => {
    const remapped = remap(csv, csvHeaders, mapping);
    const state = await uploadRecords(type, remapped, rules, write);
    setError(state.error ? t(`errors.${state.error}`) : '');
    setResult(state.upload);
    if (state.upload?.written) toast(t('saved'));
  });

  const list = LIST[type];
  const ready = result && !result.written && result.create + result.update > 0 && !(result.bad && rules.errors === 'stop');
  const choice = (name: keyof UploadRules, value: UploadRules[keyof UploadRules], disabled = false) => (
    <label className="check"><input type="radio" name={name} checked={rules[name] === value} disabled={disabled} onChange={() => { setRules({ ...rules, [name]: value }); reset(); }} />{t(`upload.${name}.${value}` as 'upload.existing.skip')}</label>
  );
  return (
    <Page crumbs={[{ label: t(`nav.${list.nav}`), href: list.href }, { label: t('upload.button') }]} title={t('upload.title', { type: t(`nav.${list.nav}`) })}
      actions={
        <>
          <button className={ready ? 'btn-quiet' : 'btn'} disabled={!canSend || pending} onClick={() => send(false)}>{t('upload.check')}</button>
          {ready && <button className="btn" disabled={pending} onClick={() => send(true)}>{t('upload.save', { count: result.create + result.update })}</button>}
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="panel">
        <div className="section">
          <h2>{t('upload.file')}</h2>
          <p>{t('upload.help')} <a className="link" download={`${type}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(`${columns.join(',')}\n${SAMPLE[type]}\n`)}`}>{t('upload.sample')}</a></p>
          <input type="file" accept=".csv,text/csv" aria-label={t('upload.file')} className="file:me-3 file:h-7 file:rounded-lg file:border-0 file:bg-neutral-100 file:px-2.5 file:font-medium" onChange={(e) => choose(e.target.files?.[0])} />
        </div>
        {csvHeaders.length > 0 && (
          <div className="section">
            <h2>{t('upload.mapping')}</h2>
            <p>{t('upload.mappingHelp')}</p>
            <table className="w-full text-start">
              <thead className="text-start text-xs text-neutral-500"><tr><th className="py-1 text-start font-normal">{t('upload.yourColumn')}</th><th className="py-1 text-start font-normal">{t('upload.targetField')}</th></tr></thead>
              <tbody>
                {csvHeaders.map((h, i) => (
                  <tr key={`${h}-${i}`} className="border-t border-neutral-100">
                    <td className="py-1.5 pe-3 font-mono text-[12px] text-neutral-700">{h || `(${t('upload.blankHeader')})`}</td>
                    <td className="py-1.5">
                      <select className="input !mt-0 !h-8" value={mapping[i] ?? SKIP}
                        onChange={(e) => { const next = [...mapping]; next[i] = e.target.value; setMapping(next); reset(); }}>
                        <option value={SKIP}>— {t('upload.skipColumn')} —</option>
                        {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {missingRequired.length > 0 && <p className="text-orange-700">{t('upload.missingRequired', { columns: missingRequired.join(', ') })}</p>}
            {duplicates.length > 0 && <p className="text-orange-700">{t('upload.duplicateMapping', { columns: duplicates.join(', ') })}</p>}
            {mappedCount > 0 && !missingRequired.length && !duplicates.length && (
              <p className="text-neutral-500">{t('upload.mappedN', { n: mappedCount, total: csvHeaders.length })}</p>
            )}
          </div>
        )}
        <div className="section">
          <h2>{t('upload.rules')}</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <fieldset className="space-y-1.5"><legend className="mb-1 text-xs text-neutral-500">{t(`upload.match.${type}`)}</legend>{choice('existing', 'skip')}{choice('existing', 'update', !canUpdate)}</fieldset>
            <fieldset className="space-y-1.5"><legend className="mb-1 text-xs text-neutral-500">{t('upload.whenBad')}</legend>{choice('errors', 'stop')}{choice('errors', 'continue')}</fieldset>
          </div>
        </div>
        {result && (
          <div className="section" role="status">
            <h2>{t(result.written ? 'upload.done' : 'upload.checked')}</h2>
            <p>{t('upload.summary', { create: result.create, update: result.update, skip: result.skip, bad: result.bad })}</p>
            {result.bad > 0 && !result.written && rules.errors === 'stop' && <p className="text-orange-700">{t('upload.stopped')}</p>}
            {result.problems.length > 0 && (
              <ul className="space-y-1 text-red-700">
                {result.problems.map((p) => <li key={p.row}>{t('upload.row', { row: p.row })}: {t(`upload.reason.${p.reason}`, { column: p.column ?? '' })}</li>)}
              </ul>
            )}
            {result.bad > result.problems.length && <p className="text-neutral-500">{t('upload.more', { count: result.bad - result.problems.length })}</p>}
          </div>
        )}
      </div>
    </Page>
  );
}
