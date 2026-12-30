'use client';

import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useDismiss } from './actions-menu';
import { toast } from './toaster';

export type Option = { value: string; label: string };

/** Styled dropdown that matches our .input + .menu look, so native OS dropdowns
 *  never appear. Works in forms via a hidden input mirroring the current value.
 *
 *  createNew: Frappe-style '+ Create new' row at the bottom of the dropdown. On
 *  click it opens a small inline form; on save the new option is added, selected,
 *  and the dropdown closes — no page navigation. */
export function Select({
  value, onChange, options: initialOptions, name, placeholder, disabled, className = 'input', id, createNew,
}: {
  value?: string;
  onChange?: (value: string) => void;
  options: Option[];
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  createNew?: { label: string; placeholder?: string; create: (name: string) => Promise<{ id: string; name: string } | { error: string }> };
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value ?? '');
  const [at, setAt] = useState(0);
  const [options, setOptions] = useState<Option[]>(initialOptions);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const createInput = useRef<HTMLInputElement>(null);
  const box = useDismiss(() => { setOpen(false); setCreating(false); });

  useEffect(() => { setCurrent(value ?? ''); }, [value]);
  useEffect(() => { setOptions(initialOptions); }, [initialOptions]);
  useEffect(() => { if (creating) setTimeout(() => createInput.current?.focus(), 10); }, [creating]);

  const picked = options.find((o) => o.value === current);
  const change = (v: string) => { setCurrent(v); onChange?.(v); setOpen(false); btn.current?.focus(); };

  const doCreate = async () => {
    if (!createNew || !newName.trim() || saving) return;
    setSaving(true);
    try {
      const res = await createNew.create(newName.trim());
      if ('error' in res) {
        toast(res.error === 'duplicate' ? 'That name already exists.' : 'Could not create.');
        return;
      }
      setOptions((cur) => [...cur, { value: res.id, label: res.name }]);
      setCurrent(res.id);
      onChange?.(res.id);
      setCreating(false);
      setNewName('');
      setOpen(false);
      btn.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) { e.preventDefault(); setOpen(true); setAt(Math.max(0, options.findIndex((o) => o.value === current))); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(options.length - 1, at + 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (options[at]) change(options[at].value); }
    }
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setCreating(false); }
  };

  return (
    <div className="relative" ref={box}>
      {name && <input type="hidden" name={name} value={current} />}
      <button ref={btn} type="button" id={id} disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        className={`${className} text-start !pe-7 ${disabled ? 'cursor-not-allowed opacity-70' : ''}`}
        onClick={() => !disabled && setOpen(!open)} onKeyDown={onKey}>
        <span className={picked ? 'text-neutral-900' : 'text-neutral-400'}>{picked?.label ?? placeholder ?? ''}</span>
        <ChevronDown size={14} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-neutral-500" aria-hidden />
      </button>
      {open && (
        <div role="listbox" className="menu inset-x-0 !top-full !mt-1 max-h-72 overflow-y-auto">
          {options.map((o, i) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === current}
              className={`menu-item ${i === at ? 'bg-neutral-100' : ''}`}
              onMouseEnter={() => setAt(i)}
              onMouseDown={(e) => { e.preventDefault(); change(o.value); }}>
              <span className="flex-1">{o.label}</span>
              {o.value === current && <Check size={13} className="text-neutral-500" aria-hidden />}
            </button>
          ))}
          {createNew && (
            <div className="border-t border-neutral-100 mt-1 pt-1">
              {!creating ? (
                <button type="button" className="menu-item text-neutral-600 font-medium"
                  onMouseDown={(e) => { e.preventDefault(); setCreating(true); }}>
                  <Plus size={13} className="text-neutral-500" aria-hidden />
                  {createNew.label}
                </button>
              ) : (
                <div className="px-2 py-1.5 space-y-1.5" onMouseDown={(e) => e.stopPropagation()}>
                  <input ref={createInput} className="input !mt-0 !h-7"
                    placeholder={createNew.placeholder ?? 'Name'}
                    value={newName} onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); doCreate(); }
                      if (e.key === 'Escape') { e.preventDefault(); setCreating(false); setNewName(''); }
                    }} />
                  <div className="flex gap-1.5">
                    <button type="button" className="btn !h-6 !text-[11px] flex-1" disabled={!newName.trim() || saving}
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
