import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat, showPercent } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { listItems } from '@/modules/stock';

export default async function Items() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listItems(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.stock') }, { label: t('nav.items') }]} title={t('nav.items')} actions={
      <>
        <Link className="btn-quiet" href="/app/items/labels">{t('labels.title')}</Link>
        {can('item.upload') && can('item.create') && <Link className="btn-quiet" href="/app/upload/item">{t('upload.button')}</Link>}
        {can('item.create') && <Link className="btn" href="/app/items/new">+ {t('items.new')}</Link>}
      </>
    }>
      <ListView add={can('item.create') ? { label: t('items.new'), href: '/app/items/new' } : undefined}
        filterBy={1}
        columns={[t('items.name'), t('fields.status'), t('items.sku'), t('items.barcode'), t('items.rate'), t('items.taxRate')]}
        rows={rows.map((i) => {
          const status = t(i.disabled ? 'ui.disabled' : 'ui.enabled');
          return {
            key: i.id, href: `/app/items/${i.id}`,
            cells: [
              { text: i.name }, { text: status, node: <Indicator tone={i.disabled ? 'gray' : 'green'}>{status}</Indicator> }, { text: i.sku }, { text: i.barcode ?? '' },
              { text: `${money(i.price)} / ${i.unit}`, sort: String(i.price) }, { text: showPercent(i.taxRate) },
            ],
          };
        })}
      />
    </Page>
  );
}
