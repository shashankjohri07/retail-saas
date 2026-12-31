'use client';

import { UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import { assignRecord } from '@/app/actions';
import { useDismiss } from './actions-menu';
import { toast } from './toaster';

export type Teammate = { id: string; name: string };

export function AssignControl({ refType, refId, teammates, excluded }: {
  refType: string; refId: string; teammates: Teammate[]; excluded: string[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Teammate | null>(null);
  const [note, setNote] = useState('');
  const [pending, start] = useTransition();
  const box = useDismiss(() => { setOpen(false); setPicked(null); setNote(''); setQuery(''); });
  const noteRef = useRef<HTMLInputElement>(null);

  const available = teammates.filter((m) => !excluded.includes(m.id));
  const q = query.trim().toLowerCase();
  const filtered = q ? available.filter((m) => m.name.toLowerCase().includes(q)) : available;

  const choose = (m: Teammate) => { setPicked(m); setQuery(''); setTimeout(() => noteRef.current?.focus(), 0); };

  const submit = () => {
    if (!picked) return;
    start(async () => {
      const fd = new FormData();
      fd.set('refType', refType); fd.set('refId', refId);
      fd.set('assignee', picked.id); fd.set('description', note.trim());
      const result = await assignRecord({ ok: false }, fd);
      if (!result.ok) { toast(result.error ?? t('errors.invalid')); return; }
      setOpen(false); setPicked(null); setNote(''); setQuery('');
      router.refresh();
    });
  };

  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn-quiet" onClick={() => setOpen(!open)} aria-expanded={open}>
        <UserPlus size={14} />{t('ui.assign')}
      </button>
      {open && (
        <div className="menu w-72">
          {!picked ? (
            <>
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder={t('ui.assignPlaceholder')} className="input !mt-0 mb-1" />
              <div className="max-h-56 overflow-y-auto">
                {filtered.map((m) => (
                  <button key={m.id} type="button" className="menu-item" onClick={() => choose(m)}>{m.name}</button>
                ))}
                {!filtered.length && <p className="px-2 py-1.5 text-neutral-500">{t('ui.noResults')}</p>}
              </div>
            </>
          ) : (
            <div className="space-y-2 p-1">
              <p className="text-xs text-neutral-500">{t('ui.assignTo')}</p>
              <p className="font-medium text-neutral-900">{picked.name}</p>
              <input ref={noteRef} value={note} onChange={(e) => setNote(e.target.value)}
                placeholder={t('ui.assignPlaceholder')} maxLength={1000}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
                className="input !mt-0" />
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className="btn-quiet" onClick={() => setPicked(null)}>{t('ui.cancel')}</button>
                <button type="button" className="btn" disabled={pending} onClick={submit}>{pending ? '…' : t('ui.assign')}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
