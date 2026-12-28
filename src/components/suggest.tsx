'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDismiss } from './actions-menu';
import { toast } from './toaster';

export type Found<T> = { items: T[]; exact?: string; error?: string };

/**
 * A search box with suggestions. A barcode scanner types the code and presses Enter, so Enter looks the text
 * up at once and clears the box, ready for the next scan.
 */
export function Suggest<T extends { id: string }>({ label, icon, search, onPick, show, autoFocus, footer }: {
  label: string; icon?: ReactNode; search: (text: string) => Promise<Found<T>>; onPick: (item: T) => void;
  show: (item: T) => { title: string; detail: string }; autoFocus?: boolean; footer?: ReactNode;
}) {
  const t = useTranslations();
  const id = useId();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ text: string; items: T[] }>();
  const [at, setAt] = useState(0);
  const typed = useRef('');
  const box = useDismiss(() => setFound(undefined));

  const change = (value: string) => { typed.current = value.trim(); setText(value); setAt(0); if (!value.trim()) setFound(undefined); };
  const pick = (item: T) => { change(''); onPick(item); };

  useEffect(() => {
    const wanted = text.trim();
    if (!wanted) return;
    const timer = setTimeout(async () => {
      const result = await search(wanted);
      if (typed.current !== wanted) return; // Something newer was typed or scanned.
      if (result.error) toast(t(`errors.${result.error}`), true);
      else setFound({ text: wanted, items: result.items });
    }, 180);
    return () => clearTimeout(timer);
    // `search` is a new function on every render; only the text matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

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
    if (!result.items.length) return toast(t('billing.noMatch', { text: wanted }), true);
    if (!typed.current) { change(wanted); setFound({ text: wanted, items: result.items }); }
  }

  const open = !!found && !!text.trim();
  return (
    <div className="relative" ref={box}>
      {icon && <span className="absolute start-2.5 top-1/2 -translate-y-1/2 text-neutral-500">{icon}</span>}
      <input className={`input !mt-0 !h-8 ${icon ? '!ps-8' : ''}`} role="combobox" aria-expanded={open} aria-controls={id} aria-label={label} placeholder={label}
        aria-activedescendant={open && found.items[at] ? `${id}-${at}` : undefined} autoComplete="off" autoFocus={autoFocus} value={text} onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, (found?.items.length ?? 1) - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); void enter(); }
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
          {!found.items.length && <p className="px-2 py-1.5 text-neutral-500">{t('ui.noResults')}</p>}
          {footer}
        </div>
      )}
    </div>
  );
}
