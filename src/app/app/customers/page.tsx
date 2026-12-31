import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listCustomers } from '@/modules/selling';

export default async function Customers() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('customer.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listCustomers(caller);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.customers') }]} title={t('nav.customers')} actions={
      <>
        {can('customer.upload') && can('customer.create') && <Link className="btn-quiet" href="/app/upload/customer">{t('upload.button')}</Link>}
        {can('customer.create') && <Link className="btn" href="/app/customers/new">+ {t('ui.newCustomer')}</Link>}
      </>
    }>
      <ListView add={can('customer.create') ? { label: t('ui.newCustomer'), href: '/app/customers/new' } : undefined}
        filterBy={1}
        columns={[t('fields.customerName'), t('fields.status'), t('fields.type'), t('fields.phone'), t('auth.email')]}
        rows={rows.map((c) => {
          const status = t(c.disabled ? 'ui.disabled' : 'ui.enabled');
          return {
            key: c.id, href: `/app/customers/${c.id}`,
            cells: [{ text: c.name }, { text: status, node: <Indicator tone={c.disabled ? 'gray' : 'green'}>{status}</Indicator> }, { text: t(`fields.${c.type}`) }, { text: c.phone ?? '' }, { text: c.email ?? '' }],
          };
        })}
      />
    </Page>
  );
}
