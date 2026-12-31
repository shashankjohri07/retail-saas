'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { addComment } from '@/app/actions';
import { toast } from './toaster';

export function TimelineComposer({ entityType, entityId }: { entityType: string; entityId: string }) {
  const t = useTranslations();
  const router = useRouter();
  const [body, setBody] = useState('');
  const [pending, start] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);

  const post = () => {
    const text = body.trim();
    if (!text) { ref.current?.focus(); return; }
    start(async () => {
      const fd = new FormData();
      fd.set('refType', entityType);
      fd.set('refId', entityId);
      fd.set('body', text);
      const result = await addComment({ ok: false }, fd);
      if (!result.ok) { toast(result.error ?? t('errors.invalid')); return; }
      setBody('');
      router.refresh();
    });
  };

  return (
    <div className="rounded-lg border border-neutral-200 p-3">
      <textarea ref={ref} value={body} onChange={(e) => setBody(e.target.value)}
        placeholder={t('ui.commentPlaceholder')} rows={2}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') post(); }}
        className="w-full resize-y rounded border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-500"
        maxLength={4000} />
      <div className="mt-2 flex items-center justify-between">
        <span className="text-xs text-neutral-500">⌘/Ctrl+Enter</span>
        <button type="button" onClick={post} disabled={pending || !body.trim()}
          className="btn btn-primary btn-sm">{pending ? '…' : t('ui.post')}</button>
      </div>
    </div>
  );
}
