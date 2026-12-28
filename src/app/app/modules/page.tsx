import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { saveModules } from '@/app/actions';
import { FormPage, Section } from '@/components/form-page';
import { pageContext } from '@/lib/page';
import { ALL_MODULES } from '@/modules/platform';

export default async function Modules() {
  const [t, { can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('settings.write')) notFound();
  return (
    <FormPage crumbs={[{ label: t('nav.modules') }]} title={t('modules.title')} action={saveModules}>
      <Section><p>{t('modules.help')}</p>
        <div className="space-y-2">
          {ALL_MODULES.map((m) => (
            <label key={m} className="check"><input type="checkbox" name={m} defaultChecked={modules[m]} />{t(`modules.${m}`)}</label>
          ))}
          <label className="check"><input type="checkbox" checked disabled />{t('modules.selling')} <span className="text-neutral-500">({t('modules.always')})</span></label>
        </div>
      </Section>
    </FormPage>
  );
}
