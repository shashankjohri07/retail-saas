'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useAction, type Action } from './action-form';
import type { Crumb } from './crumbs';
import { Indicator, Page, type Tone } from './page';

/** A record form: Save at the top right (or Cmd/Ctrl+S) and a "Not Saved" mark while there are changes. */
export function FormPage({ crumbs, title, status, action, saveLabel, menu, readOnly, isNew, children, before, after, sidebar }: {
  crumbs: Crumb[]; title: string; status?: { tone: Tone; label: string }; action: Action; saveLabel?: string;
  menu?: ReactNode; readOnly?: boolean; isNew?: boolean; children: ReactNode; before?: ReactNode; after?: ReactNode; sidebar?: ReactNode;
}) {
  const t = useTranslations();
  const id = useId();
  const [dirty, setDirty] = useState(false);
  const { state, pending, onSubmit, error } = useAction(action, () => setDirty(false));

  useEffect(() => {
    if (readOnly) return;
    const save = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        (document.getElementById(id) as HTMLFormElement).requestSubmit();
      }
    };
    addEventListener('keydown', save);
    return () => removeEventListener('keydown', save);
  }, [id, readOnly]);

  const shown = isNew || dirty ? { tone: 'orange' as const, label: t('ui.notSaved') } : status;
  return (
    <Page crumbs={crumbs} title={title} indicator={shown && <Indicator tone={shown.tone}>{shown.label}</Indicator>}
      sidebar={sidebar}
      actions={<>{menu}{!readOnly && <button form={id} className="btn" disabled={pending}>{saveLabel ?? t('actions.save')}</button>}</>}>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      {state.link && <p role="status" className="rounded-lg bg-green-50 px-4 py-2.5 text-green-800">{t('team.link')} <code className="break-all">{state.link}</code></p>}
      {before}
      <form id={id} onSubmit={onSubmit} onChange={() => setDirty(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).dataset.scan !== undefined) e.preventDefault(); }}>
        <fieldset disabled={readOnly} className="panel min-w-0">{children}</fieldset>
      </form>
      {after}
    </Page>
  );
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return <div className="section">{title && <h2>{title}</h2>}{children}</div>;
}

/** One-line help text under a field. Keep it short — ~10 words. */
export function Hint({ children }: { children: ReactNode }) {
  return <span className="mt-1 block text-xs text-neutral-500">{children}</span>;
}
