import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { listInvoices } from '@/modules/selling';
import { STATUS_TONE } from './status';

export default async function Billing() {
  const [t, { caller, can, date, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listInvoices(caller);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.billing') }]} title={t('nav.billing')} actions={can('invoice.create') && <Link className="btn" href="/app/billing/new">+ {t('billing.new')}</Link>}>
      <ListView add={can('invoice.create') ? { label: t('billing.new'), href: '/app/billing/new' } : undefined}
        filterBy={1}
        columns={[t('billing.number'), t('fields.status'), t('billing.customer'), t('billing.branch'), t('billing.date'), t('billing.total')]}
        rows={rows.map((r) => {
          const status = t(`billing.status.${r.status}`);
          const at = r.submittedAt ?? r.createdAt;
          return {
            key: r.id, href: `/app/billing/${r.id}`,
            cells: [
              { text: r.number ?? t('billing.draft') }, { text: status, node: <Indicator tone={STATUS_TONE[r.status]}>{status}</Indicator> }, { text: r.customer ?? t('billing.walkIn') },
              { text: r.branch }, { text: date.format(at), sort: at.toISOString() }, { text: moneyFormat(r.currency, business.locale)(r.total), sort: String(r.total) },
            ],
          };
        })}
      />
      {rows.length === 500 && <p className="text-neutral-500">{t('billing.newest')}</p>}
    </Page>
  );
}
