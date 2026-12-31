'use client';

import { ArrowDown, ArrowUp, ListFilter } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Select } from './select';

/** `text` is used to search, filter and sort; `node` is what is shown when it differs.
 *  `align` right-aligns numeric columns with tabular-nums; defaults to start. */
export type Cell = { text: string; node?: ReactNode; sort?: string; align?: 'start' | 'end' };
export type Row = { key: string; href?: string; cells: Cell[]; action?: ReactNode };

const PAGE = 20;

export function ListView({ columns, rows, filterBy, add }: {
  columns: string[]; rows: Row[]; filterBy?: number;
  /** Shown in place of the list while there is nothing in it. */
  add?: { label: string; href: string };
}) {
  const t = useTranslations('ui');
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState('');
  const [sort, setSort] = useState<{ column: number; down: boolean }>();
  const [limit, setLimit] = useState(PAGE);

  const wanted = query.trim().toLowerCase();
  const found = rows.filter((r) =>
    (!wanted || r.cells.some((c) => c.text.toLowerCase().includes(wanted))) && (!only || r.cells[filterBy!]!.text === only));
  if (sort) {
    const key = (r: Row) => r.cells[sort.column]!.sort ?? r.cells[sort.column]!.text;
    found.sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }) * (sort.down ? -1 : 1));
  }
  const shown = found.slice(0, limit);
  const hasActions = rows.some((r) => r.action);

  if (!rows.length) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-neutral-500">
        <p>{t('empty')}</p>
        {add && <Link className="btn" href={add.href}>{add.label}</Link>}
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-3">
        <input className="input !mt-0 !w-48" placeholder={t('filterBy', { column: columns[0]! })} aria-label={t('filterBy', { column: columns[0]! })} value={query} onChange={(e) => setQuery(e.target.value)} />
        {filterBy !== undefined && (
          <div className="!w-52"><Select className="input !mt-0 !w-52" value={only} onChange={(v) => setOnly(v)}
            options={[{ value: '', label: columns[filterBy]! }, ...[...new Set(rows.map((r) => r.cells[filterBy]!.text))].map((v) => ({ value: v, label: v }))]} /></div>
        )}
        {(query || only) && <button className="btn-quiet ms-auto" onClick={() => { setQuery(''); setOnly(''); }}><ListFilter size={13} />{t('clear')}</button>}
      </div>
      <div className="overflow-x-auto">
        <table className="cards w-full">
          <thead>
            <tr className="border-b border-neutral-200">
              {columns.map((c, i) => {
                const align = rows[0]?.cells[i]?.align ?? 'start';
                return (
                  <th key={c} className={`px-3 py-2 text-xs font-normal text-neutral-500 ${align === 'end' ? 'text-end' : 'text-start'}`} aria-sort={sort?.column === i ? (sort.down ? 'descending' : 'ascending') : undefined}>
                    <button className="inline-flex items-center gap-1 hover:text-neutral-900" onClick={() => setSort({ column: i, down: sort?.column === i && !sort.down })}>
                      {c}{sort?.column === i && (sort.down ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                );
              })}
              {hasActions && <th aria-label={t('more')} />}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className={`border-b border-neutral-100 hover:bg-neutral-50 ${r.href ? 'cursor-pointer' : ''}`} onClick={() => r.href && router.push(r.href)}>
                {r.cells.map((c, i) => (
                  <td key={i} data-label={columns[i]} className={`h-10 px-3 ${i ? '' : 'font-medium text-neutral-900'} ${c.align === 'end' ? 'text-end tabular-nums' : ''}`}>
                    {i === 0 && r.href ? <Link href={r.href} onClick={(e) => e.stopPropagation()}>{c.node ?? c.text}</Link> : (c.node ?? c.text) && <span>{c.node ?? c.text}</span>}
                  </td>
                ))}
                {hasActions && <td className="px-3 text-end">{r.action}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!found.length && <p className="py-16 text-center text-neutral-500">{t('empty')}</p>}
      <div className="flex items-center justify-between py-3 text-xs text-neutral-500">
        <span>{t('count', { shown: shown.length, total: found.length })}</span>
        {found.length > limit && <button className="btn-quiet" onClick={() => setLimit(limit + PAGE)}>{t('loadMore')}</button>}
      </div>
    </div>
  );
}
