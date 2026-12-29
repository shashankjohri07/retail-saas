import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Hint, Section } from '@/components/form-page';
import { decimals, showDecimal, showPercent } from '@/lib/money';

type Item = {
  id: string; name: string; sku: string; barcode: string | null;
  brandId?: string | null; categoryId?: string | null; unit: string;
  description?: string | null; hsnCode?: string | null;
  isStockItem?: boolean; allowNegativeStock?: boolean;
  isSalesItem?: boolean; isPurchaseItem?: boolean;
  price: number; purchaseRate?: number; taxRate: number;
  reorderLevel?: number | null;
};
type Option = { id: string; name: string };

function Toggle({ name, label, help, defaultChecked }: { name: string; label: string; help?: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-start gap-2 py-1.5">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 h-4 w-4" />
      <span>
        <span className="block text-sm text-neutral-900">{label}</span>
        {help && <span className="block text-xs text-neutral-500">{help}</span>}
      </span>
    </label>
  );
}

export function ItemFields({ item, currency, brands, categories, units }: { item?: Item; currency: string; brands: Option[]; categories: Option[]; units: Option[] }) {
  const t = useTranslations();
  const places = decimals(currency);
  const select = (name: 'brandId' | 'categoryId', options: Option[], placeholder: string, master: 'brands' | 'categories') => {
    const key = name === 'brandId' ? 'brand' : 'category';
    return (
      <label>
        <span className="flex items-baseline justify-between">{t(`items.${key}`)}<Link className="text-xs text-neutral-500 hover:text-neutral-900" href={`/app/${master}/new`}>+ {t('actions.new')}</Link></span>
        <select className="input" name={name} defaultValue={item?.[name] ?? ''}>
          <option value="">{placeholder}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <Hint>{t(`hints.item${key === 'brand' ? 'Brand' : 'Category'}`)}</Hint>
      </label>
    );
  };
  const b = (v: boolean | undefined, fallback: boolean) => v ?? fallback;
  return (
    <>
      {item && <input type="hidden" name="id" value={item.id} />}

      <Section title={t('items.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('items.name')}<input className="input" name="name" required maxLength={150} defaultValue={item?.name} /><Hint>{t('hints.itemName')}</Hint></label>
          <label>
            <span className="flex items-baseline justify-between">{t('items.unit')}<Link className="text-xs text-neutral-500 hover:text-neutral-900" href="/app/units/new">+ {t('actions.new')}</Link></span>
            <input className="input" name="unit" list="units-list" maxLength={20} placeholder={units[0]?.name ?? 'Nos'} defaultValue={item?.unit} />
            <datalist id="units-list">{units.map((u) => <option key={u.id} value={u.name} />)}</datalist>
            <Hint>{t('hints.itemUnit')}</Hint>
          </label>
          <label>{t('items.sku')}<input className="input" name="sku" required maxLength={60} defaultValue={item?.sku} /><Hint>{t('hints.itemSku')}</Hint></label>
          <label>{t('items.barcode')}<input className="input" name="barcode" maxLength={60} defaultValue={item?.barcode ?? ''} data-scan /><Hint>{t('hints.itemBarcode')}</Hint></label>
          {select('brandId', brands, t('items.anyBrand'), 'brands')}
          {select('categoryId', categories, t('items.anyCategory'), 'categories')}
          <label className="sm:col-span-2">{t('items.description')}<textarea className="input min-h-20" name="description" maxLength={2000} defaultValue={item?.description ?? ''} /><Hint>{t('hints.itemDescription')}</Hint></label>
          <label>{t('items.hsnCode')}<input className="input" name="hsnCode" maxLength={8} placeholder="e.g. 8471" defaultValue={item?.hsnCode ?? ''} /><Hint>{t('hints.itemHsn')}</Hint></label>
        </div>
      </Section>

      <Section title={t('items.inventory')}>
        <div className="grid gap-1 sm:grid-cols-2">
          <Toggle name="isStockItem" label={t('items.isStockItem')} help={t('hints.itemIsStock')} defaultChecked={b(item?.isStockItem, true)} />
          <Toggle name="allowNegativeStock" label={t('items.allowNegativeStock')} help={t('hints.itemAllowNegative')} defaultChecked={b(item?.allowNegativeStock, false)} />
          <Toggle name="isSalesItem" label={t('items.isSalesItem')} help={t('hints.itemIsSales')} defaultChecked={b(item?.isSalesItem, true)} />
          <Toggle name="isPurchaseItem" label={t('items.isPurchaseItem')} help={t('hints.itemIsPurchase')} defaultChecked={b(item?.isPurchaseItem, false)} />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>{t('items.reorderLevel')}<input className="input" name="reorderLevel" inputMode="decimal" placeholder={t('items.reorderLevelPlaceholder')} defaultValue={item?.reorderLevel == null ? '' : String(item.reorderLevel)} /><Hint>{t('hints.itemReorder')}</Hint></label>
        </div>
      </Section>

      <Section title={t('items.pricing')}>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>{t('items.sellingPrice', { currency })}<input className="input" name="price" required inputMode="decimal" defaultValue={item && showDecimal(item.price, places)} /><Hint>{t('hints.itemPrice')}</Hint></label>
          <label>{t('items.buyingPrice', { currency })}<input className="input" name="purchaseRate" inputMode="decimal" placeholder="0" defaultValue={item?.purchaseRate != null ? showDecimal(item.purchaseRate, places) : ''} /><Hint>{t('hints.itemBuyingPrice')}</Hint></label>
          <label>{t('items.taxRate')}<input className="input" name="taxRate" inputMode="decimal" placeholder="0" defaultValue={item && showPercent(item.taxRate)} /><Hint>{t('hints.itemTax')}</Hint></label>
        </div>
        <p className="text-xs text-neutral-500">{t('items.taxNote')}</p>
      </Section>
    </>
  );
}
