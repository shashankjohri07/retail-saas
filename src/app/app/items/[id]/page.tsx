import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { deleteItem, saveItem, setItemDisabled } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Assignments } from '@/components/assignments';
import { Attachments } from '@/components/attachments';
import { Timeline } from '@/components/timeline';
import { FormPage } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { getItem, stockOf } from '@/modules/stock';
import { activeMasters } from '@/modules/platform';
import { ItemFields } from '../item-fields';

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const [item, m, onHand] = await Promise.all([getItem(caller, id), activeMasters(caller), can('stock.read') ? stockOf(caller, id) : Promise.resolve([])]);
  if (!item) notFound();
  const { name, disabled } = item;
  return (
    <FormPage crumbs={[{ label: t('nav.stock') }, { label: t('nav.items'), href: '/app/items' }, { label: name }]} title={name} action={saveItem} readOnly={!can('item.write')}
      status={disabled ? { tone: 'gray', label: t('ui.disabled') } : { tone: 'green', label: t('ui.enabled') }}
      menu={<ActionsMenu items={[
        ...(can('item.write') ? [{ label: t(disabled ? 'actions.enable' : 'actions.disable'), confirm: t(disabled ? 'confirm.enableCustomer' : 'confirm.disableItem', { name }), action: setItemDisabled, fields: { id, disabled: String(!disabled) } }] : []),
        ...(can('item.delete') ? [{ label: t('actions.delete'), danger: true, confirm: t('confirm.deleteItem', { name }), action: deleteItem, fields: { id } }] : []),
      ]} />}
      after={<><Attachments entityType="item" entityId={id} /><Timeline entityType="item" entityId={id} /><Assignments entityType="item" entityId={id} /></>}>
      <ItemFields item={item} currency={business.currency} brands={m.brands} categories={m.categories} units={m.units} />
      {onHand.length > 0 && (
        <div className="section !border-t !border-neutral-200">
          <h2>{t('stock.onHand')}</h2>
          <table className="w-full tabular-nums">
            <thead><tr className="text-xs text-neutral-500"><th className="px-3 py-2 text-start font-normal">{t('stock.branch')}</th><th className="px-3 py-2 text-end font-normal">{t('stock.qty')}</th></tr></thead>
            <tbody>{onHand.map((r) => <tr key={r.branchId} className="border-t border-neutral-100"><td className="px-3 py-2 text-neutral-900">{r.branch}</td><td className="px-3 py-2 text-end">{Number(r.qty)} {item.unit}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </FormPage>
  );
}
