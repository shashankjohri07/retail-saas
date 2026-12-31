'use client';

import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useDismiss } from './actions-menu';
import { toast } from './toaster';

export type Option = { value: string; label: string };

/** Styled dropdown that matches our .input + .menu look, so native OS dropdowns
 *  never appear. Supports:
 *  - controlled (value/onChange) and form-driven (name) modes
 *  - live search with highlighted matches (Frappe-style)
 *  - inline '+ Create new' option with modal-less quick form
 *  - keyboard: ↑↓ Enter Esc, type to filter */
export function Select({
  value, onChange, options: initialOptions, name, placeholder, disabled, className = 'input', id, createNew, searchable,
}: {
  value?: string;
  onChange?: (value: string) => void;
  options: Option[];
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  /** Default: auto-enable when there are more than 7 options. */
  searchable?: boolean;
  createNew?: { label: string; placeholder?: string; create: (name: string) => Promise<{ id: string; name: string } | { error: string }> };
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value ?? '');
  const [at, setAt] = useState(0);
  const [options, setOptions] = useState<Option[]>(initialOptions);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const createInput = useRef<HTMLInputElement>(null);
  const box = useDismiss(() => { setOpen(false); setCreating(false); setQuery(''); });

  const canSearch = searchable ?? options.length > 7;

  useEffect(() => { setCurrent(value ?? ''); }, [value]);
  useEffect(() => { setOptions(initialOptions); }, [initialOptions]);
  useEffect(() => { if (open && canSearch && !creating) setTimeout(() => searchInput.current?.focus(), 10); }, [open, canSearch, creating]);
  useEffect(() => { if (creating) setTimeout(() => createInput.current?.focus(), 10); }, [creating]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const starts = options.filter((o) => o.label.toLowerCase().startsWith(q));
    const contains = options.filter((o) => !o.label.toLowerCase().startsWith(q) && o.label.toLowerCase().includes(q));
    return [...starts, ...contains];
  }, [query, options]);

  const picked = options.find((o) => o.value === current);
  const change = (v: string) => { setCurrent(v); onChange?.(v); setOpen(false); setQuery(''); btn.current?.focus(); };

  const doCreate = async (seed?: string) => {
    const nm = (seed ?? newName).trim();
    if (!createNew || !nm || saving) return;
    setSaving(true);
    try {
      const res = await createNew.create(nm);
      if ('error' in res) {
        toast(res.error === 'duplicate' ? 'That name already exists.' : 'Could not create.');
        return;
      }
      setOptions((cur) => [...cur, { value: res.id, label: res.name }]);
      setCurrent(res.id);
      onChange?.(res.id);
      setCreating(false);
      setNewName(''); setQuery('');
      setOpen(false);
      btn.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const triggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) { e.preventDefault(); setOpen(true); setAt(Math.max(0, options.findIndex((o) => o.value === current))); return; }
    }
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setCreating(false); }
  };

  const listKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(filtered.length - 1, at + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[at]) change(filtered[at].value);
      else if (createNew && query.trim()) doCreate(query);
    } else if (e.key === 'Escape') { e.preventDefault(); if (query) setQuery(''); else setOpen(false); }
  };

  const highlight = (label: string): React.ReactNode => {
    const q = query.trim();
    if (!q) return label;
    const idx = label.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return label;
    return <>{label.slice(0, idx)}<mark className="bg-yellow-200 px-0 text-neutral-900">{label.slice(idx, idx + q.length)}</mark>{label.slice(idx + q.length)}</>;
  };

  return (
    <div className="relative" ref={box}>
      {name && <input type="hidden" name={name} value={current} />}
      <button ref={btn} type="button" id={id} disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        className={`${className} text-start !pe-7 ${disabled ? 'cursor-not-allowed opacity-70' : ''}`}
        onClick={() => !disabled && setOpen(!open)} onKeyDown={triggerKey}>
        <span className={`block truncate ${picked ? 'text-neutral-900' : 'text-neutral-400'}`}>{picked?.label ?? placeholder ?? ''}</span>
        <ChevronDown size={14} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-neutral-500" aria-hidden />
      </button>
      {open && (
        <div role="listbox" className="menu inset-x-0 !top-full !mt-1 flex max-h-80 flex-col !p-0">
          {canSearch && !creating && (
            <div className="relative border-b border-neutral-100 p-1.5">
              <Search size={12} className="absolute start-3 top-1/2 -translate-y-1/2 text-neutral-400" aria-hidden />
              <input ref={searchInput} className="input !mt-0 !h-7 !ps-7 !text-[12px]"
                placeholder="Search..." value={query}
                onChange={(e) => { setQuery(e.target.value); setAt(0); }}
                onKeyDown={listKey} />
            </div>
          )}
          <div className="max-h-60 overflow-y-auto p-1">
            {filtered.length === 0 && (
              <div className="px-2 py-3 text-center text-xs text-neutral-500">
                {query ? `No match for "${query}"` : 'No options'}
              </div>
            )}
            {filtered.map((o, i) => (
              <button key={o.value} type="button" role="option" aria-selected={o.value === current}
                className={`menu-item ${i === at ? 'bg-neutral-100' : ''}`}
                onMouseEnter={() => setAt(i)}
                onMouseDown={(e) => { e.preventDefault(); change(o.value); }}>
                <span className="flex-1">{highlight(o.label)}</span>
                {o.value === current && <Check size={13} className="text-neutral-500" aria-hidden />}
              </button>
            ))}
          </div>
          {createNew && (
            <div className="border-t border-neutral-100 p-1">
              {!creating ? (
                <button type="button" className="menu-item text-neutral-700 font-medium"
                  onMouseDown={(e) => { e.preventDefault(); setCreating(true); setNewName(query); }}>
                  <Plus size={13} className="text-neutral-500" aria-hidden />
                  {query ? `${createNew.label}: "${query}"` : createNew.label}
                </button>
              ) : (
                <div className="space-y-1.5 px-2 py-1.5" onMouseDown={(e) => e.stopPropagation()}>
                  <input ref={createInput} className="input !mt-0 !h-7"
                    placeholder={createNew.placeholder ?? 'Name'}
                    value={newName} onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); doCreate(); }
                      if (e.key === 'Escape') { e.preventDefault(); setCreating(false); setNewName(''); }
                    }} />
                  <div className="flex gap-1.5">
                    <button type="button" className="btn !h-6 flex-1 !text-[11px]" disabled={!newName.trim() || saving}
                      onMouseDown={(e) => { e.preventDefault(); doCreate(); }}>
                      {saving ? '...' : 'Save'}
                    </button>
                    <button type="button" className="btn-quiet !h-6 !text-[11px]"
                      onMouseDown={(e) => { e.preventDefault(); setCreating(false); setNewName(''); }}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
