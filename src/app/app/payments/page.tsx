import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { listPayments } from '@/modules/selling';

export default async function Payments() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listPayments(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.payments') }]} title={t('nav.payments')}
      actions={can('payment.create') && <Link className="btn" href="/app/payments/new">+ {t('payments.new')}</Link>}>
      <ListView
        filterBy={2}
        columns={[t('payments.number'), t('fields.status'), t('payments.party'), t('payments.mode'), t('payments.receivedAt'), t('payments.amount')]}
        rows={rows.map((r) => {
          const tone: 'green' | 'gray' | 'red' = r.status === 'submitted' ? 'green' : r.status === 'cancelled' ? 'red' : 'gray';
          const status = t(`billing.status.${r.status}`);
          return {
            key: r.id, href: `/app/payments/${r.id}`,
            cells: [
              { text: r.number ?? status },
              { text: status, node: <Indicator tone={tone}>{status}</Indicator> },
              { text: r.party ?? '' },
              { text: t(`payments.modes.${r.mode}`) },
              { text: r.receivedAt },
              { text: money(Number(r.amount)), sort: String(r.amount) },
            ],
          };
        })}
      />
      {rows.length === 500 && <p className="text-neutral-500">{t('billing.newest')}</p>}
    </Page>
  );
}
