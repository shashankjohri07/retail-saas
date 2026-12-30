'use client';

import { X } from 'lucide-react';
import { useEffect, useState } from 'react';

type Shortcut = { keys: string; action: string };

/** Mounts a global keydown listener that recognises Frappe-style shortcuts.
 *  Ctrl+S / Cmd+S submits the nearest form; '?' opens a help overlay. */
export function KeyboardShortcuts() {
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      // Ctrl/Cmd + S: find the primary submit button on the page and click it.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        // Prefer the submit of a focused form; otherwise the first .btn in page actions.
        const form = (target as HTMLElement | null)?.closest('form');
        const btn = form?.querySelector('button[type="submit"]:not([disabled])') as HTMLButtonElement | null
          ?? document.querySelector('header + div button.btn:not([disabled])') as HTMLButtonElement | null
          ?? document.querySelector('button.btn:not([disabled])') as HTMLButtonElement | null;
        btn?.click();
        return;
      }

      // '?' (Shift+/) opens the shortcut help overlay.
      if (!typing && e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShowHelp((v) => !v);
        return;
      }

      // Esc closes the overlay.
      if (e.key === 'Escape' && showHelp) {
        setShowHelp(false);
        return;
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [showHelp]);

  if (!showHelp) return null;

  const items: Shortcut[] = [
    { keys: 'Ctrl / Cmd + S', action: 'Save or submit the current form' },
    { keys: 'Ctrl / Cmd + K', action: 'Jump to any page' },
    { keys: 'Esc', action: 'Close dropdowns, overlays, suggestions' },
    { keys: '↑ / ↓ + Enter', action: 'Navigate and pick from a list' },
    { keys: 'F2', action: 'Focus the scanner on the POS screen' },
    { keys: '?', action: 'Open or close this help' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowHelp(false)}>
      <div className="panel w-full max-w-md shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
          <h2 className="!text-base">Keyboard shortcuts</h2>
          <button className="rounded p-1 hover:bg-neutral-100" aria-label="Close" onClick={() => setShowHelp(false)}><X size={14} /></button>
        </div>
        <div className="p-4">
          <table className="w-full text-sm">
            <tbody>
              {items.map((it) => (
                <tr key={it.keys} className="border-b border-neutral-100 last:border-b-0">
                  <td className="py-2"><kbd className="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">{it.keys}</kbd></td>
                  <td className="py-2 text-neutral-700">{it.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
