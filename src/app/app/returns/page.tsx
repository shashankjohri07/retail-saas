import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { listReturns } from '@/modules/selling';

export default async function Returns() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.return')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listReturns(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.returns') }]} title={t('returns.title')}>
      <ListView
        filterBy={2}
        columns={[t('returns.number'), t('fields.status'), t('billing.number'), t('nav.customers'), t('returns.total')]}
        rows={rows.map((r) => {
          const tone = statusTone(r.status);
          const status = t(`billing.status.${r.status}`);
          return {
            key: r.id, href: `/app/returns/${r.id}`,
            cells: [
              { text: r.number },
              { text: status, node: <Indicator tone={tone}>{status}</Indicator> },
              { text: r.invoiceNumber ?? '', node: <Link className="link" href={`/app/billing/${r.invoiceId}`}>{r.invoiceNumber}</Link> },
              { text: r.customer ?? '' },
              { text: money(Number(r.total)), sort: String(r.total) },
            ],
          };
        })}
      />
    </Page>
  );
}
