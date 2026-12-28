import { useTranslations } from 'next-intl';
import { Section } from '@/components/form-page';
import { decimals, showDecimal, showPercent } from '@/lib/money';

type Item = { id: string; name: string; sku: string; barcode: string | null; unit: string; price: number; taxRate: number };

export function ItemFields({ item, currency }: { item?: Item; currency: string }) {
  const t = useTranslations('items');
  return (
    <>
      {item && <input type="hidden" name="id" value={item.id} />}
      <Section title={t('details')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('name')}<input className="input" name="name" required maxLength={150} defaultValue={item?.name} /></label>
          <label>{t('unit')}<input className="input" name="unit" maxLength={20} placeholder="Nos" defaultValue={item?.unit} /></label>
          <label>{t('sku')}<input className="input" name="sku" required maxLength={60} defaultValue={item?.sku} /></label>
          {/* A scanner ends with Enter, which would otherwise save a half-filled form. */}
          <label>{t('barcode')}<input className="input" name="barcode" maxLength={60} defaultValue={item?.barcode ?? ''} data-scan /></label>
        </div>
      </Section>
      <Section title={t('pricing')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>{t('price', { currency })}<input className="input" name="price" required inputMode="decimal" defaultValue={item && showDecimal(item.price, decimals(currency))} /></label>
          <label>{t('taxRate')}<input className="input" name="taxRate" inputMode="decimal" placeholder="0" defaultValue={item && showPercent(item.taxRate)} /></label>
        </div>
        <p className="text-xs text-neutral-500">{t('taxNote')}</p>
      </Section>
    </>
  );
}
