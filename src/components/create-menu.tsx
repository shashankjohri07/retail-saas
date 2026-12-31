'use client';

import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { createFrom } from '@/app/actions';
import { useDismiss } from './actions-menu';

/** The "Create" button: what can be made next from this record. */
export function CreateMenu({ from, id, options }: { from: 'lead' | 'quotation' | 'order'; id: string; options: { to: 'customer' | 'quotation' | 'order' | 'invoice'; label: string }[] }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const box = useDismiss(() => setOpen(false));
  if (!options.length) return null;
  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{t('crm.create')} <ChevronDown size={14} /></button>
      {open && (
        <form action={createFrom} className="menu">
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="id" value={id} />
          {options.map((o) => <button key={o.to} className="menu-item" name="to" value={o.to}>{o.label}</button>)}
        </form>
      )}
    </div>
  );
}
