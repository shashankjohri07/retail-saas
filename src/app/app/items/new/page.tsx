import { getTranslations } from 'next-intl/server';
import { saveItem } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { activeMasters } from '@/modules/platform';
import { ItemFields } from '../item-fields';

export default async function NewItem() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.create')) return <p className="pt-6">{t('noAccess')}</p>;
  const m = await activeMasters(caller);
  return <FormPage isNew crumbs={[{ label: t('nav.stock') }, { label: t('nav.items'), href: '/app/items' }, { label: t('items.new') }]} title={t('items.new')} action={saveItem}><ItemFields currency={business.currency} brands={m.brands} categories={m.categories} units={m.units} /></FormPage>;
}
