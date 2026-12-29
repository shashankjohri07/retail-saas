import { useTranslations } from 'next-intl';

const COUNTRIES = 'AE AR AT AU BD BE BH BR CA CH CL CN CO CZ DE DK EG ES ET FI FR GB GH GR HK HU ID IE IL IN IQ IT JO JP KE KR KW LB LK MA MX MY NG NL NO NP NZ OM PE PH PK PL PT QA RO RU SA SE SG TH TR TW TZ UA UG US VN ZA'.split(' ');
const LOCALES = ['en-US', 'en-GB', 'en-IN', 'hi-IN', 'ar-AE', 'de-DE', 'es-ES', 'fr-FR', 'pt-BR', 'ja-JP', 'zh-CN'];

export type BusinessValues = { name: string; country: string; currency: string; timezone: string; locale: string; address?: string | null };
const EMPTY: BusinessValues = { name: '', country: 'US', currency: 'USD', timezone: 'UTC', locale: 'en-US' };

const HINT = { name: 'businessName', address: 'businessAddress', country: 'businessCountry', currency: 'businessCurrency', timezone: 'businessTimezone', locale: 'businessLocale' } as const;

export function DetailFields({ values = EMPTY }: { values?: BusinessValues }) {
  const t = useTranslations();
  const f = useTranslations('fields');
  return (
    <div className="space-y-3">
      <label>{f('businessName')}<input className="input" name="name" required minLength={2} maxLength={100} defaultValue={values.name} /><span className="mt-1 block text-xs text-neutral-500">{t(`hints.${HINT.name}`)}</span></label>
      <label>{f('address')}<input className="input" name="address" maxLength={300} defaultValue={values.address ?? ''} /><span className="mt-1 block text-xs text-neutral-500">{t(`hints.${HINT.address}`)}</span></label>
    </div>
  );
}

export function RegionFields({ values = EMPTY }: { values?: BusinessValues }) {
  const t = useTranslations();
  const f = useTranslations('fields');
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const select = (field: 'country' | 'currency' | 'timezone' | 'locale', items: string[], label: (x: string) => string = (x) => x) => (
    <label>{f(field)}
      <select className="input" name={field} defaultValue={values[field]}>
        {(items.includes(values[field]) ? items : [values[field], ...items]).map((x) => <option key={x} value={x}>{label(x)}</option>)}
      </select>
      <span className="mt-1 block text-xs text-neutral-500">{t(`hints.${HINT[field]}`)}</span>
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {select('country', COUNTRIES, (c) => names.of(c) ?? c)}
      {select('currency', Intl.supportedValuesOf('currency'))}
      {select('timezone', ['UTC', 'Asia/Kolkata', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'Asia/Kolkata' && z !== 'UTC')])}
      {select('locale', LOCALES)}
    </div>
  );
}
