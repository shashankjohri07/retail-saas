import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { listPayments } from '@/modules/selling';

export default async function Payments() {
  const [t, { caller, can, business, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listPayments(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.payments') }]} title={t('nav.payments')}
      actions={can('payment.create') && <>
        {modules.buying && can('supplier.read') && <Link className="btn-quiet" href="/app/payments/new?type=supplier">{t('payments.paySupplier')}</Link>}
        <Link className="btn" href="/app/payments/new">+ {t('payments.new')}</Link>
      </>}>
      <ListView add={{ label: t('payments.new'), href: '/app/payments/new' }}
        filterBy={2}
        columns={[t('payments.number'), t('fields.status'), t('payments.who'), t('payments.direction'), t('payments.mode'), t('payments.date'), t('payments.amount')]}
        rows={rows.map((r) => {
          const tone = statusTone(r.status);
          const status = t(`billing.status.${r.status}`);
          return {
            key: r.id, href: `/app/payments/${r.id}`,
            cells: [
              { text: r.number ?? status },
              { text: status, node: <Indicator tone={tone}>{status}</Indicator> },
              { text: r.party ?? t('billing.walkIn') },
              { text: t(r.partyType === 'supplier' ? 'payments.out' : 'payments.in') },
              { text: t(`payments.modes.${r.mode}`) },
              { text: dayFormat(business.locale)(r.receivedAt), sort: r.receivedAt },
              { text: money(Number(r.amount)), sort: String(r.amount) },
            ],
          };
        })}
      />
      {rows.length === 500 && <p className="text-neutral-500">{t('billing.newest')}</p>}
    </Page>
  );
}
