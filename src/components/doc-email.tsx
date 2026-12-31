import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { listEmailsForRef } from '@/modules/email';
import { EmailButtonClient } from './doc-email-client';

/** History + Email button for one record. Never crashes the parent page. */
export async function DocEmail({ entityType, entityId, defaultTo, defaultSubject, defaultBody, link }: {
  entityType: string; entityId: string;
  defaultTo?: string | null; defaultSubject?: string; defaultBody?: string; link?: string;
}) {
  try {
    const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
    if (!can('email.read')) return null;
    const rows = await listEmailsForRef(caller, entityType, entityId).catch(() => []);
    return (
      <EmailButtonClient
        entityType={entityType}
        entityId={entityId}
        canSend={can('email.write')}
        defaultTo={defaultTo ?? ''}
        defaultSubject={defaultSubject ?? ''}
        defaultBody={defaultBody ?? ''}
        link={link ?? ''}
        sendLabel={t('docEmail.send')}
        composeTitle={t('docEmail.compose')}
        toLabel={t('docEmail.to')}
        subjectLabel={t('docEmail.subject')}
        bodyLabel={t('docEmail.body')}
        includeLinkLabel={t('docEmail.includeLink')}
        submitLabel={t('docEmail.submit')}
        cancelLabel={t('docEmail.cancel')}
        heading={t('docEmail.history')}
        empty={t('docEmail.empty')}
        history={rows.map((r) => ({
          id: r.id, to: r.recipient, subject: r.subject, status: r.status,
          when: date.format(r.sentAt ?? r.createdAt),
          statusLabel: t(`email.status.${r.status}`),
        }))}
      />
    );
  } catch (err) {
    console.error('DocEmail render failed:', err);
    return null;
  }
}
