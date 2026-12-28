import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionsMenu, type MenuAction } from '@/components/actions-menu';
import { Activity } from '@/components/activity';
import { FormPage, Section } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { getMaster, type MasterType } from '@/modules/platform';
import { deleteMaster, saveMaster, setMasterDisabled } from '@/app/actions';

/** Reused for brand, category and unit, so the three stay identical. */
export async function MasterForm({ type, title, backLabel, id }: { type: MasterType; title: string; backLabel: string; id?: string }) {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('item.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const existing = id ? await getMaster(caller, type, id) : null;
  if (id && !existing) notFound();
  const save = saveMaster.bind(null, type);
  const disable = setMasterDisabled.bind(null, type);
  const remove = deleteMaster.bind(null, type);
  const name = existing?.name ?? title;
  const status = existing ? (existing.disabled ? { tone: 'gray' as const, label: t('ui.disabled') } : { tone: 'green' as const, label: t('ui.enabled') }) : undefined;
  const items: MenuAction[] = !existing ? [] : [
    ...(can('item.write') ? [{ label: t(existing.disabled ? 'actions.enable' : 'actions.disable'),
      confirm: t(existing.disabled ? 'confirm.enableCustomer' : 'confirm.disableCustomer', { name: existing.name }),
      action: disable, fields: { id: existing.id, disabled: String(!existing.disabled) } }] : []),
    ...(can('item.delete') ? [{ label: t('actions.delete'), danger: true,
      confirm: t('confirm.deleteMaster', { name: existing.name }), action: remove, fields: { id: existing.id } }] : []),
  ];
  return (
    <FormPage isNew={!id} crumbs={[{ label: t('nav.masters') }, { label: backLabel, href: `/app/${type === 'category' ? 'categories' : `${type}s`}` }, { label: name }]}
      title={name} action={save} readOnly={!!id && !can('item.write')}
      status={status}
      menu={existing && items.length > 0 && <ActionsMenu items={items} />}
      after={existing && <Activity entityType={type} entityId={existing.id} />}>
      {existing && <input type="hidden" name="id" value={existing.id} />}
      <Section><label className="max-w-sm">{t('fields.name')}<input className="input" name="name" required minLength={1} maxLength={80} autoFocus defaultValue={existing?.name} /></label></Section>
    </FormPage>
  );
}
