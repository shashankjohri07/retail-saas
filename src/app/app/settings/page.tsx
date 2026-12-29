import { getTranslations } from 'next-intl/server';
import { updateBusiness, verifyTaxId } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Activity } from '@/components/activity';
import { DetailFields, RegionFields } from '@/components/business-fields';
import { FormPage, Section } from '@/components/form-page';
import { Indicator } from '@/components/page';
import { pageContext } from '@/lib/page';

const TONE = { verified: 'green', failed: 'red', unverified: 'orange' } as const;

export default async function Settings() {
  const [t, { business, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('settings.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const edit = can('settings.write');
  return (
    <FormPage crumbs={[{ label: t('nav.setup') }, { label: t('nav.settings') }]} title={t('nav.settings')} action={updateBusiness} readOnly={!edit}
      after={
        <>
          <div className="panel"><div className="section">
            <div className="flex items-center gap-2.5"><h2>{t('settings.gst')}</h2><Indicator tone={TONE[business.taxStatus]}>{t(`settings.status.${business.taxStatus}`)}</Indicator></div>
            <p className="text-neutral-500">{t('settings.gstNote')}</p>
            {business.legalName && <p>{t('onboarding.legalName')}: <span className="text-neutral-900">{business.legalName}</span></p>}
            {edit && (
              <ActionForm action={verifyTaxId} className="space-y-2">
                <div className="flex max-w-sm items-end gap-2">
                  <label className="flex-1">{t('settings.gstin')}<input className="input" name="gstin" defaultValue={business.taxId ?? ''} required maxLength={15} /></label>
                  <Submit className="btn-quiet">{t('actions.verify')}</Submit>
                </div>
              </ActionForm>
            )}
          </div></div>
          <Activity entityType="business" entityId={business.id} />
        </>
      }>
      <Section title={t('settings.business')}><DetailFields values={business} /></Section>
      <Section title={t('ui.location')}><RegionFields values={business} /></Section>
    </FormPage>
  );
}
