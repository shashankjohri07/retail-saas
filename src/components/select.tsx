'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useDismiss } from './actions-menu';

export type Option = { value: string; label: string };

/** Styled dropdown that matches our .input + .menu look, so native OS dropdowns
 *  never appear. Works in forms via a hidden input mirroring the current value. */
export function Select({
  value, onChange, options, name, placeholder, disabled, className = 'input', id,
}: {
  value?: string;
  onChange?: (value: string) => void;
  options: Option[];
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(value ?? '');
  const [at, setAt] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useDismiss(() => setOpen(false));

  useEffect(() => { setCurrent(value ?? ''); }, [value]);

  const picked = options.find((o) => o.value === current);
  const change = (v: string) => { setCurrent(v); onChange?.(v); setOpen(false); btn.current?.focus(); };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!open) { e.preventDefault(); setOpen(true); setAt(Math.max(0, options.findIndex((o) => o.value === current))); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(options.length - 1, at + 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (options[at]) change(options[at].value); }
    }
    if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); }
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
        <div role="listbox" className="menu inset-x-0 !top-full !mt-1 max-h-60 overflow-y-auto">
          {options.map((o, i) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === current}
              className={`menu-item ${i === at ? 'bg-neutral-100' : ''}`}
              onMouseEnter={() => setAt(i)}
              onMouseDown={(e) => { e.preventDefault(); change(o.value); }}>
              <span className="flex-1">{o.label}</span>
              {o.value === current && <Check size={13} className="text-neutral-500" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
