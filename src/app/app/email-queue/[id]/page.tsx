import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cancelEmail, retryEmail } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Indicator, Page, type Tone } from '@/components/page';
import { pageContext } from '@/lib/page';
import { getEmail } from '@/modules/email';

const TONE: Record<string, Tone> = {
  queued: 'orange', sending: 'orange', sent: 'green', delivered: 'green',
  bounced: 'red', complained: 'red', failed: 'red', cancelled: 'gray',
};

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, date }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('email.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const row = await getEmail(caller, id);
  if (!row) notFound();

  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.emailQueue'), href: '/app/email-queue' }, { label: row.subject }]} title={row.subject}
      indicator={<Indicator tone={TONE[row.status] ?? 'gray'}>{t(`email.status.${row.status}`)}</Indicator>}
      actions={can('email.write') && (
        <ActionsMenu items={[
          ...(['failed', 'cancelled'].includes(row.status) ? [{ label: t('email.retry'), action: retryEmail, fields: { id }, confirm: t('email.confirmRetry') }] : []),
          ...(['queued', 'failed'].includes(row.status) ? [{ label: t('email.cancel'), danger: true, action: cancelEmail, fields: { id }, confirm: t('email.confirmCancel') }] : []),
        ]} />
      )}>
      <div className="panel">
        <div className="section">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-neutral-500">{t('email.to')}</dt><dd className="text-neutral-900">{row.recipient}</dd>
            <dt className="text-neutral-500">{t('email.attempts')}</dt><dd className="text-neutral-900">{row.attempts} / {row.maxAttempts}</dd>
            {row.providerMessageId && <><dt className="text-neutral-500">{t('email.providerId')}</dt><dd className="font-mono text-xs text-neutral-700">{row.providerMessageId}</dd></>}
            {row.lastEvent && <><dt className="text-neutral-500">{t('email.lastEvent')}</dt><dd className="text-neutral-900">{t(`email.events.${row.lastEvent}`, { default: row.lastEvent })} · {row.lastEventAt && date.format(row.lastEventAt)}</dd></>}
            <dt className="text-neutral-500">{t('email.queued')}</dt><dd className="text-neutral-900">{date.format(row.createdAt)}</dd>
            {row.sentAt && <><dt className="text-neutral-500">{t('email.sent')}</dt><dd className="text-neutral-900">{date.format(row.sentAt)}</dd></>}
            <dt className="text-neutral-500">{t('email.nextTry')}</dt><dd className="text-neutral-900">{date.format(row.sendAfter)}</dd>
          </dl>
          {row.lastError && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p className="font-medium">{t('email.lastError')}</p>
              <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-xs">{row.lastError}</pre>
            </div>
          )}
        </div>
        <div className="section !border-t !border-neutral-200">
          <h2>{t('email.preview')}</h2>
          <iframe title={t('email.preview')} className="h-96 w-full rounded-lg border border-neutral-200 bg-white" srcDoc={row.bodyHtml ?? `<pre>${row.bodyText ?? ''}</pre>`} sandbox="" />
        </div>
      </div>
    </Page>
  );
}
