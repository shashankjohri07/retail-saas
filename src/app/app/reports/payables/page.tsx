import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { payablesBySupplier } from '@/modules/selling';

export default async function PayablesReport() {
  const [t, { caller, can, business, modules, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('payment.read') || !can('supplier.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await payablesBySupplier(caller);
  const money = moneyFormat(business.currency, business.locale);
  const total = rows.reduce((s, r) => s + Number(r.outstanding), 0);
  return (
    <Page crumbs={[{ label: t('reports.title'), href: '/app' }, { label: t('reports.payables') }]} title={t('reports.payables')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('reports.payables')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{money(total)}</p></div>
        <div className="panel p-4"><p className="text-xs text-neutral-500">{t('nav.suppliers')}</p><p className="mt-1.5 text-xl font-semibold text-neutral-900">{rows.length}</p></div>
      </div>
      <ListView
        filterBy={0}
        columns={[t('nav.suppliers'), t('payments.received'), t('payments.paid'), t('payments.outstanding'), t('payments.lastReceipt'), t('payments.pay')]}
        rows={rows.map((r) => ({
          key: r.supplierId,
          cells: [
            { text: r.name, node: <Link className="link" href={`/app/suppliers/${r.supplierId}`}>{r.name}</Link> },
            { text: money(Number(r.billed)), sort: String(r.billed), align: 'end' as const },
            { text: money(Number(r.paid)), sort: String(r.paid), align: 'end' as const },
            { text: money(Number(r.outstanding)), sort: String(r.outstanding), align: 'end' as const },
            { text: r.lastBill ? date.format(new Date(r.lastBill)) : '' },
            { text: '', node: can('payment.create') && Number(r.outstanding) > 0 ? <Link className="link" href={`/app/payments/new?type=supplier&party=${r.supplierId}`}>{t('payments.pay')}</Link> : null },
          ],
        }))}
      />
    </Page>
  );
}
