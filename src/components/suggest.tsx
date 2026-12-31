'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDismiss } from './actions-menu';
import { toast } from './toaster';

export type Found<T> = { items: T[]; exact?: string; error?: string };

/**
 * A search box with suggestions. A barcode scanner types the code and presses Enter, so Enter looks the text
 * up at once and clears the box, ready for the next scan.
 *
 * createNew: Frappe-style '+ Create new' row shown under the suggestions. On click (or Enter when nothing
 * matches) the typed text seeds a new record; on save the caller's onPick fires with the new item.
 */
export function Suggest<T extends { id: string }>({ label, icon, search, onPick, show, autoFocus, footer, createNew, instant }: {
  label: string; icon?: ReactNode; search: (text: string) => Promise<Found<T>>; onPick: (item: T) => void;
  show: (item: T) => { title: string; detail: string }; autoFocus?: boolean; footer?: ReactNode;
  createNew?: { label: string; create: (name: string) => Promise<{ id: string; name: string } | { error: string }> };
  /** Skip the 180ms debounce — set when `search` is a local filter with no network cost. */
  instant?: boolean;
}) {
  const t = useTranslations();
  const id = useId();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [found, setFound] = useState<{ text: string; items: T[] }>();
  const [at, setAt] = useState(0);
  const typed = useRef('');
  const box = useDismiss(() => { setFound(undefined); setFocused(false); });

  const change = (value: string) => { typed.current = value.trim(); setText(value); setAt(0); };
  const pick = (item: T) => { setFocused(false); change(''); setFound(undefined); onPick(item); };

  useEffect(() => {
    if (!focused) return;
    const wanted = text.trim();
    const run = async () => {
      const result = await search(wanted);
      if (typed.current !== wanted) return; // Something newer was typed or scanned.
      if (result.error) toast(t(`errors.${result.error}`), true);
      else setFound({ text: wanted, items: result.items });
    };
    if (instant || !wanted) { void run(); return; }
    const timer = setTimeout(run, 180);
    return () => clearTimeout(timer);
    // `search` is a new function on every render; only the text matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, instant, focused]);

  async function doCreate() {
    const nm = text.trim();
    if (!createNew || !nm) return;
    const res = await createNew.create(nm);
    if ('error' in res) return toast(res.error === 'duplicate' ? 'That name already exists.' : 'Could not create.', true);
    change('');
    onPick({ id: res.id, name: res.name } as unknown as T);
  }

  async function enter() {
    const wanted = text.trim();
    if (!wanted) return;
    const chosen = found?.text === wanted ? found.items[at] : undefined;
    if (chosen) return pick(chosen);
    change('');
    const result = await search(wanted);
    if (result.error) return toast(t(`errors.${result.error}`), true);
    const exact = result.items.find((i) => i.id === result.exact);
    if (exact) return onPick(exact);
    if (!result.items.length) {
      if (createNew) { change(wanted); setFound({ text: wanted, items: [] }); return; }
      return toast(t('billing.noMatch', { text: wanted }), true);
    }
    if (!typed.current) { change(wanted); setFound({ text: wanted, items: result.items }); }
  }

  const open = !!found;
  return (
    <div className="relative" ref={box}>
      {icon && <span className="absolute start-2.5 top-1/2 -translate-y-1/2 text-neutral-500">{icon}</span>}
      <input className={`input !mt-0 !h-8 ${icon ? '!ps-8' : ''}`} role="combobox" aria-expanded={open} aria-controls={id} aria-label={label} placeholder={label}
        aria-activedescendant={open && found.items[at] ? `${id}-${at}` : undefined} autoComplete="off" autoFocus={autoFocus} value={text} onChange={(e) => change(e.target.value)}
        onFocus={() => setFocused(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, (found?.items.length ?? 1) - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); void enter(); }
          if (e.key === 'Escape') { e.preventDefault(); setFound(undefined); setFocused(false); }
        }} />
      {open && (
        <div className="menu !end-auto start-0 w-full">
          <ul id={id} role="listbox">
            {found.items.map((item, i) => {
              const { title, detail } = show(item);
              return (
                <li key={item.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className={`menu-item cursor-pointer ${i === at ? 'bg-neutral-100' : ''}`} onClick={() => pick(item)}>
                  <span className="min-w-0 flex-1 truncate">{title}</span><span className="text-xs text-neutral-500">{detail}</span>
                </li>
              );
            })}
          </ul>
          {!found.items.length && !createNew && <p className="px-2 py-1.5 text-neutral-500">{t('ui.noResults')}</p>}
          {createNew && text.trim() && (
            <button type="button" className="menu-item w-full border-t border-neutral-100 text-neutral-700 font-medium"
              onClick={() => void doCreate()}>
              <Plus size={13} className="text-neutral-500" aria-hidden />
              {createNew.label}: &ldquo;{text.trim()}&rdquo;
            </button>
          )}
          {footer}
        </div>
      )}
    </div>
  );
}
