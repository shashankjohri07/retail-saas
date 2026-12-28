import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Section } from '@/components/form-page';
import { decimals, showDecimal, showPercent } from '@/lib/money';

type Item = { id: string; name: string; sku: string; barcode: string | null; brandId?: string | null; categoryId?: string | null; unit: string; price: number; taxRate: number };
type Option = { id: string; name: string };

export function ItemFields({ item, currency, brands, categories, units }: { item?: Item; currency: string; brands: Option[]; categories: Option[]; units: Option[] }) {
  const t = useTranslations();
  const select = (name: 'brandId' | 'categoryId', options: Option[], placeholder: string, master: 'brands' | 'categories') => (
    <label>
      <span className="flex items-baseline justify-between">{t(`items.${name === 'brandId' ? 'brand' : 'category'}`)}<Link className="text-xs text-neutral-500 hover:text-neutral-900" href={`/app/${master}/new`}>+ {t('actions.new')}</Link></span>
      <select className="input" name={name} defaultValue={item?.[name] ?? ''}>
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
  return (
    <>
      {item && <input type="hidden" name="id" value={item.id} />}
      <Section title={t('items.details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('items.name')}<input className="input" name="name" required maxLength={150} defaultValue={item?.name} /></label>
          <label>
            <span className="flex items-baseline justify-between">{t('items.unit')}<Link className="text-xs text-neutral-500 hover:text-neutral-900" href="/app/units/new">+ {t('actions.new')}</Link></span>
            <input className="input" name="unit" list="units-list" maxLength={20} placeholder={units[0]?.name ?? 'Nos'} defaultValue={item?.unit} />
            <datalist id="units-list">{units.map((u) => <option key={u.id} value={u.name} />)}</datalist>
          </label>
          <label>{t('items.sku')}<input className="input" name="sku" required maxLength={60} defaultValue={item?.sku} /></label>
          <label>{t('items.barcode')}<input className="input" name="barcode" maxLength={60} defaultValue={item?.barcode ?? ''} data-scan /></label>
          {select('brandId', brands, t('items.anyBrand'), 'brands')}
          {select('categoryId', categories, t('items.anyCategory'), 'categories')}
        </div>
      </Section>
      <Section title={t('items.pricing')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('items.price', { currency })}<input className="input" name="price" required inputMode="decimal" defaultValue={item && showDecimal(item.price, decimals(currency))} /></label>
          <label>{t('items.taxRate')}<input className="input" name="taxRate" inputMode="decimal" placeholder="0" defaultValue={item && showPercent(item.taxRate)} /></label>
        </div>
        <p className="text-xs text-neutral-500">{t('items.taxNote')}</p>
      </Section>
    </>
  );
}
