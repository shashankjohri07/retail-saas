import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { saveOpeningStock } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { pageContext } from '@/lib/page';
import { listBranches } from '@/modules/platform';
import { listItems as fetchItems } from '@/modules/stock';

export default async function Opening() {
  const [t, { caller, can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.stock || !can('stock.adjust')) notFound();
  const [branches, items] = await Promise.all([listBranches(caller), fetchItems(caller)]);
  if (!branches.length || !items.length) return <p className="pt-6">{t('stock.noneToOpen')}</p>;
  return (
    <Page crumbs={[{ label: t('nav.stock'), href: '/app/stock' }, { label: t('stock.openingTitle') }]} title={t('stock.openingTitle')}>
      <ActionForm action={saveOpeningStock} className="panel">
        <div className="section">
          <label className="max-w-sm">{t('stock.branch')}
            <Select name="branchId" value={branches[0]!.id} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
          </label>
          <p className="text-neutral-500">{t('stock.openingHelp')}</p>
        </div>
        <div className="section overflow-x-auto">
          <table className="w-full">
            <thead><tr className="border-b border-neutral-200 text-xs text-neutral-500"><th className="px-3 py-2 text-start font-normal">{t('items.name')}</th><th className="px-3 py-2 text-start font-normal">{t('items.unit')}</th><th className="px-3 py-2 text-end font-normal">{t('stock.openingQty')}</th></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id} className="border-b border-neutral-100 last:border-b-0">
                <td className="px-3 py-1.5 font-medium text-neutral-900">{i.name}<input type="hidden" name="itemId" value={i.id} /></td>
                <td className="px-3 py-1.5 text-neutral-500">{i.unit}</td>
                <td className="px-3 py-1.5 text-end"><input className="input !mt-0 !w-28 text-end" name="qty" inputMode="decimal" defaultValue="0" aria-label={t('stock.openingQtyOf', { name: i.name })} /></td>
              </tr>))}
            </tbody>
          </table>
        </div>
        <div className="section flex justify-end"><Submit>{t('stock.postOpening')}</Submit></div>
      </ActionForm>
    </Page>
  );
}
