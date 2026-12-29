import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page, type Tone } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listEmails } from '@/modules/email';

const TONE: Record<string, Tone> = {
  queued: 'orange', sending: 'orange', sent: 'green', delivered: 'green',
  bounced: 'red', complained: 'red', failed: 'red', cancelled: 'gray',
};

export default async function EmailQueue() {
  const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('email.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listEmails(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('nav.emailQueue') }]} title={t('nav.emailQueue')}>
      <p className="text-neutral-500">{t('email.pageHelp')}</p>
      <ListView filterBy={1}
        columns={[t('email.subject'), t('fields.status'), t('email.to'), t('email.attempts'), t('email.lastEvent'), t('email.when')]}
        rows={rows.map((r) => {
          const status = t(`email.status.${r.status}`);
          const event = r.lastEvent ? t(`email.events.${r.lastEvent}`, { default: r.lastEvent }) : '';
          const when = r.sentAt ?? r.sendAfter ?? r.createdAt;
          return {
            key: r.id, href: `/app/email-queue/${r.id}`,
            cells: [
              { text: r.subject },
              { text: status, node: <Indicator tone={TONE[r.status] ?? 'gray'}>{status}</Indicator> },
              { text: r.recipient },
              { text: `${r.attempts} / ${r.maxAttempts}`, sort: String(r.attempts) },
              { text: event },
              { text: date.format(when), sort: when.toISOString() },
            ],
          };
        })}
      />
      <p className="text-xs text-neutral-500">{t('email.worker')} <Link className="link" href="/app/settings">{t('nav.settings')}</Link></p>
    </Page>
  );
}
