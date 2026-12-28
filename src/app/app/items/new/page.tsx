import { getTranslations } from 'next-intl/server';
import { saveItem } from '@/app/actions';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { ItemFields } from '../item-fields';

export default async function NewItem() {
  const [t, { can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormPage isNew crumbs={[{ label: t('nav.items'), href: '/app/items' }, { label: t('items.new') }]} title={t('items.new')} action={saveItem}><ItemFields currency={business.currency} /></FormPage>;
}
