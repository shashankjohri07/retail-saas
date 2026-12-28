import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteItem, saveItem, setItemDisabled } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Activity } from '@/components/activity';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { getItem } from '@/modules/stock';
import { ItemFields } from '../item-fields';

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const item = await getItem(caller, id);
  if (!item) notFound();
  const { name, disabled } = item;
  return (
    <FormPage crumbs={[{ label: t('nav.items'), href: '/app/items' }, { label: name }]} title={name} action={saveItem} readOnly={!can('item.write')}
      status={disabled ? { tone: 'gray', label: t('ui.disabled') } : { tone: 'green', label: t('ui.enabled') }}
      menu={<ActionsMenu items={[
        ...(can('item.write') ? [{ label: t(disabled ? 'actions.enable' : 'actions.disable'), confirm: t(disabled ? 'confirm.enableCustomer' : 'confirm.disableItem', { name }), action: setItemDisabled, fields: { id, disabled: String(!disabled) } }] : []),
        ...(can('item.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteItem', { name }), action: deleteItem, fields: { id } }] : []),
      ]} />}
      after={<Activity entityType="item" entityId={id} />}>
      <ItemFields item={item} currency={business.currency} />
    </FormPage>
  );
}
