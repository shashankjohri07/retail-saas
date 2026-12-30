import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { posCatalog } from '@/modules/stock';
import { LabelPrinter } from './label-printer';

export default async function LabelsPage() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const catalog = await posCatalog(caller);
  return <LabelPrinter items={catalog.map((i) => ({ id: i.id, name: i.name, sku: i.sku, barcode: i.barcode, price: i.price }))}
    currency={business.currency} locale={business.locale} tradeName={business.tradeName ?? business.name} />;
}
