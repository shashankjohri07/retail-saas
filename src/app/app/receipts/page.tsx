import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { listReceipts } from '@/modules/buying';
import { STATUS_TONE } from '../billing/status';

export default async function Receipts() {
  const [t, { caller, can, date, business, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('receipt.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listReceipts(caller);
  return (
    <Page crumbs={[{ label: t('nav.buying') }, { label: t('nav.receipts') }]} title={t('nav.receipts')} actions={can('receipt.create') && <Link className="btn" href="/app/receipts/new">+ {t('receipts.new')}</Link>}>
      <ListView add={can('receipt.create') ? { label: t('receipts.new'), href: '/app/receipts/new' } : undefined}
        filterBy={1}
        columns={[t('receipts.number'), t('fields.status'), t('receipts.supplier'), t('billing.branch'), t('billing.date'), t('billing.total')]}
        rows={rows.map((r) => {
          const status = t(`billing.status.${r.status}`);
          const at = r.submittedAt ?? r.createdAt;
          return {
            key: r.id, href: `/app/receipts/${r.id}`,
            cells: [
              { text: r.number ?? t('receipts.draft') }, { text: status, node: <Indicator tone={STATUS_TONE[r.status]}>{status}</Indicator> }, { text: r.supplier ?? '' },
              { text: r.branch }, { text: date.format(at), sort: at.toISOString() }, { text: moneyFormat(r.currency, business.locale)(r.total), sort: String(r.total) },
            ],
          };
        })}
      />
      {rows.length === 500 && <p className="text-neutral-500">{t('billing.newest')}</p>}
    </Page>
  );
}
