'use client';

import { Mail, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { sendDocEmail } from '@/app/actions';
import { toast } from './toaster';

type HistoryRow = { id: string; to: string; subject: string; status: string; when: string; statusLabel: string };

export function EmailButtonClient({
  entityType, entityId, canSend, defaultTo, defaultSubject, defaultBody, link,
  sendLabel, composeTitle, toLabel, subjectLabel, bodyLabel, includeLinkLabel, submitLabel, cancelLabel,
  heading, empty, history,
}: {
  entityType: string; entityId: string; canSend: boolean;
  defaultTo: string; defaultSubject: string; defaultBody: string; link: string;
  sendLabel: string; composeTitle: string; toLabel: string; subjectLabel: string; bodyLabel: string; includeLinkLabel: string;
  submitLabel: string; cancelLabel: string; heading: string; empty: string; history: HistoryRow[];
}) {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(defaultTo);
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(defaultBody);
  const [includeLink, setIncludeLink] = useState(!!link);
  const [pending, start] = useTransition();

  const send = () => {
    if (!to.includes('@')) { toast(t('errors.invalid')); return; }
    start(async () => {
      const fd = new FormData();
      fd.set('refType', entityType);
      fd.set('refId', entityId);
      fd.set('to', to);
      fd.set('subject', subject);
      fd.set('body', body);
      if (includeLink && link) fd.set('link', link);
      const res = await sendDocEmail({}, fd);
      if (res.error) { toast(t(`errors.${res.error}`)); return; }
      toast(t('saved'));
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <section className="px-1">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2"><Mail className="size-4" />{heading}</h2>
        {canSend && (
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            <Mail className="me-1 size-4" />{sendLabel}
          </button>
        )}
      </div>
      {history.length === 0 ? (
        <p className="text-sm text-neutral-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {history.map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{h.subject}</div>
                <div className="text-xs text-neutral-500">{h.to} · {h.when}</div>
              </div>
              <span className="text-xs text-neutral-500">{h.statusLabel}</span>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-lg rounded-xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-medium">{composeTitle}</h3>
              <button aria-label={cancelLabel} className="rounded p-1 text-neutral-400 hover:bg-neutral-100" onClick={() => setOpen(false)}><X className="size-4" /></button>
            </div>
            <div className="space-y-3">
              <label className="block"><span className="label">{toLabel}</span><input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <label className="block"><span className="label">{subjectLabel}</span><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
              <label className="block"><span className="label">{bodyLabel}</span><textarea className="input min-h-32" value={body} onChange={(e) => setBody(e.target.value)} /></label>
              {link && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={includeLink} onChange={(e) => setIncludeLink(e.target.checked)} />{includeLinkLabel}</label>}
              <div className="flex justify-end gap-2">
                <button type="button" className="btn" onClick={() => setOpen(false)}>{cancelLabel}</button>
                <button type="button" className="btn" disabled={pending} onClick={send}>{submitLabel}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
