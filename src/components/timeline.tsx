import { getTranslations } from 'next-intl/server';
import { Avatar } from '@/components/page';
import { TimelineComposer } from '@/components/timeline-composer';
import { pageContext } from '@/lib/page';
import { listComments, listAudit } from '@/modules/platform';
import { listEmailsForRef } from '@/modules/email';
import { listFiles, type RefType } from '@/modules/files';
import { auditLabel } from '@/components/activity';

type Entry = {
  key: string;
  kind: 'comment' | 'audit' | 'email' | 'file';
  at: Date;
  actor: string;
  icon: string;
  text: string;
  body?: string | null;
};

/** Never throw — a single bad stream must not take down the record page it sits on. */
async function safeList<T>(fn: () => Promise<T[]>): Promise<T[]> {
  try { return await fn(); } catch { return []; }
}

/** The one Timeline: comments on top (with composer), audit events, emails, attachments — merged chronologically. */
export async function Timeline({ entityType, entityId }: { entityType: RefType; entityId: string }) {
  try {
    const [t, ctx] = await Promise.all([getTranslations(), pageContext()]);
    const { caller, can, date } = ctx;
    if (!can('comment.read') && !can('audit.read') && !can('email.read') && !can('file.read')) return null;

    const [cs, as, es, fs] = await Promise.all([
      can('comment.read') ? safeList(() => listComments(caller, entityType, entityId)) : Promise.resolve([]),
      can('audit.read') ? safeList(() => listAudit(caller, { entityType, entityId })) : Promise.resolve([]),
      can('email.read') ? safeList(() => listEmailsForRef(caller, entityType, entityId)) : Promise.resolve([]),
      can('file.read') ? safeList(() => listFiles(caller, entityType, entityId)) : Promise.resolve([]),
    ]);

    const entries: Entry[] = [
      ...cs.map((c) => ({
        key: `c:${c.id}`, kind: 'comment' as const, at: c.createdAt, actor: c.author ?? '?',
        icon: '💬', text: t('ui.comment'), body: c.body,
      })),
      ...as.map((r) => ({
        key: `a:${r.id}`, kind: 'audit' as const, at: r.createdAt, actor: r.actor ?? '?',
        icon: '●', text: t(auditLabel(r.action)),
      })),
      ...es.map((e) => ({
        key: `e:${e.id}`, kind: 'email' as const, at: e.createdAt, actor: e.recipient ?? '?',
        icon: '📧', text: `${t('ui.sent')} — ${e.subject ?? ''}`,
        body: e.status !== 'sent' ? `${e.status}${e.lastError ? ` — ${e.lastError}` : ''}` : null,
      })),
      ...fs.map((f) => ({
        key: `f:${f.id}`, kind: 'file' as const, at: f.uploadedAt, actor: f.uploadedBy ?? '?',
        icon: '📎', text: `${t('ui.attached')} — ${f.filename ?? ''}`,
      })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());

    return (
      <section className="px-1">
        <h2 className="mb-3">{t('ui.timeline')}</h2>
        {can('comment.write') && <TimelineComposer entityType={entityType} entityId={entityId} />}
        <ol className="relative ms-3 mt-4 space-y-4 border-s border-neutral-200">
          {entries.map((e) => (
            <li key={e.key} className="flex items-start gap-2 ps-6">
              <span className="absolute -start-3"><Avatar name={e.actor} /></span>
              <div className="flex-1">
                <div className="text-sm">
                  <strong className="font-medium text-neutral-900">{e.actor}</strong>
                  <span className="text-neutral-700"> {e.text}</span>
                  <span className="text-neutral-500"> · {date.format(e.at)}</span>
                </div>
                {e.body && <div className="mt-1 whitespace-pre-wrap rounded border border-neutral-200 bg-neutral-50 p-2 text-sm text-neutral-800">{e.body}</div>}
              </div>
            </li>
          ))}
          {!entries.length && <li className="ps-6 text-neutral-500">{t('ui.empty')}</li>}
        </ol>
      </section>
    );
  } catch (err) {
    // Last-resort fallback: surface nothing rather than crash the record page.
    console.error('Timeline render failed:', err);
    return null;
  }
}
