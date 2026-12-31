import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { outstandingByCustomer } from '@/modules/selling';

export default async function OutstandingReport() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await outstandingByCustomer(caller);
  const money = moneyFormat(business.currency, business.locale);
  const total = rows.reduce((s, r) => s + Number(r.outstanding), 0);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.outstanding') }]} title={t('reports.outstanding')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('reports.udhaar')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{money(total)}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('nav.customers')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{rows.length}</p></div>
      </div>
      <ListView
        columns={[t('nav.customers'), t('payments.billed'), t('payments.paid'), t('payments.outstanding'), t('payments.lastBill')]}
        rows={rows.map((r) => ({
          key: r.customerId,
          cells: [
            { text: r.name, node: <Link className="link" href={`/app/customers/${r.customerId}`}>{r.name}</Link> },
            { text: money(Number(r.billed)), sort: String(r.billed), align: 'end' as const },
            { text: money(Number(r.paid)), sort: String(r.paid), align: 'end' as const },
            { text: money(Number(r.outstanding)), sort: String(r.outstanding), align: 'end' as const },
            { text: r.lastBill ? dayFormat(business.locale)(new Date(r.lastBill).toISOString()) : '', sort: r.lastBill ? new Date(r.lastBill).toISOString() : '' },
          ],
        }))}
      />
    </Page>
  );
}
