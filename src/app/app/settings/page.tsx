import { getTranslations } from 'next-intl/server';
import { updateBusiness, verifyTaxId } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Activity } from '@/components/activity';
import { DetailFields, RegionFields } from '@/components/business-fields';
import { FormPage, Section } from '@/components/form-page';
import { Indicator } from '@/components/page';
import { Select } from '@/components/select';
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
      <Section title={t('settings.printing')}>
        <label>{t('settings.printFormat')}
          <Select name="printFormat" value={business.printFormat} disabled={!edit}
            options={[
              { value: 'a4', label: t('settings.printA4') },
              { value: 'thermal_80', label: t('settings.printThermal80') },
              { value: 'thermal_58', label: t('settings.printThermal58') },
            ]} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.printFormatHelp')}</p>
        <label>{t('settings.logoUrl')}
          <input name="logoUrl" type="url" className="input" defaultValue={business.logoUrl ?? ''} disabled={!edit} placeholder="https://..." maxLength={500} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.logoUrlHelp')}</p>
        <label>{t('settings.printHeader')}
          <input name="printHeader" className="input" defaultValue={business.printHeader ?? ''} disabled={!edit} maxLength={500} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.printHeaderHelp')}</p>
        <label>{t('settings.printFooter')}
          <textarea name="printFooter" className="input !h-20" defaultValue={business.printFooter ?? ''} disabled={!edit} maxLength={2000} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.printFooterHelp')}</p>
        <label>{t('settings.printDeclaration')}
          <textarea name="printDeclaration" className="input !h-16" defaultValue={business.printDeclaration ?? ''} disabled={!edit} maxLength={1000} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.printDeclarationHelp')}</p>
      </Section>
      <Section title={t('settings.approvals')}>
        <label>{t('settings.approvalThreshold')}
          <input name="approvalThreshold" type="number" min="0" step="1" className="input" defaultValue={Number(business.approvalThreshold)} disabled={!edit} />
        </label>
        <p className="text-xs text-neutral-500">{t('settings.approvalThresholdHelp')}</p>
      </Section>
      <Section title={t('settings.multiCurrency')}>
        <label className="check">
          <input type="checkbox" name="allowMultiCurrency" value="1" defaultChecked={business.allowMultiCurrency} disabled={!edit} />
          {t('settings.allowMultiCurrency')}
        </label>
        <p className="text-xs text-neutral-500">{t('settings.allowMultiCurrencyHelp', { base: business.currency })}</p>
      </Section>
    </FormPage>
  );
}
