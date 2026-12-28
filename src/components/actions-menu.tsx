'use client';

import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActionForm, Submit, type Action } from './action-form';

export type MenuAction = { label: string; confirm: string; action: Action; fields: Record<string, string>; danger?: boolean };

export function useDismiss(onDismiss: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const click = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onDismiss(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onDismiss(); };
    addEventListener('pointerdown', click);
    addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', click); removeEventListener('keydown', key); };
  });
  return ref;
}

function ConfirmDialog({ item, onClose }: { item: MenuAction; onClose: () => void }) {
  const t = useTranslations('ui');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={t('confirm')} className="m-auto w-full max-w-md rounded-xl p-0 text-start text-[13px] text-neutral-700 shadow-2xl backdrop:bg-black/30">
      <ActionForm action={item.action} onDone={onClose} className="">
        <div className="space-y-2 p-5"><h2>{t('confirm')}</h2><p>{item.confirm}</p></div>
        {Object.entries(item.fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="flex justify-end gap-2 px-5 pb-5">
          <button type="button" className="btn-quiet" onClick={onClose}>{t('cancel')}</button>
          <Submit className={item.danger ? 'btn-danger' : 'btn'}>{item.label}</Submit>
        </div>
      </ActionForm>
    </dialog>
  );
}

export function ConfirmButton({ item }: { item: MenuAction }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-quiet" onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{item.label}</button>
      {open && <ConfirmDialog item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ActionsMenu({ items }: { items: MenuAction[] }): ReactNode {
  const t = useTranslations('ui');
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<MenuAction>();
  const ref = useDismiss(() => setOpen(false));
  if (!items.length) return null;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn-quiet" aria-label={t('more')} aria-expanded={open} onClick={() => setOpen(!open)}><Ellipsis size={15} /></button>
      {open && (
        <div className="menu">
          {items.map((i) => <button key={i.label} type="button" className={`menu-item ${i.danger ? 'text-red-600' : ''}`} onClick={() => { setOpen(false); setChosen(i); }}>{i.label}</button>)}
        </div>
      )}
      {chosen && <ConfirmDialog item={chosen} onClose={() => setChosen(undefined)} />}
    </div>
  );
}
