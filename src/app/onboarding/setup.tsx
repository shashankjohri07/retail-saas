'use client';

import { useTranslations } from 'next-intl';
import { createBusiness } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { DetailFields, RegionFields } from '@/components/business-fields';
import { PublicCard } from '@/components/public-card';

/** Single-step business setup. GST is optional and verified from Settings later. */
export function Setup() {
  const t = useTranslations('onboarding');
  return (
    <PublicCard wide title={t('title')}>
      <ActionForm action={createBusiness} className="space-y-4">
        <DetailFields />
        <label>{t('gstin')}<input className="input" name="gstin" maxLength={15} autoComplete="off" placeholder={t('gstPlaceholder')} /></label>
        <RegionFields />
        <p className="text-xs text-neutral-500">{t('regionHelp')}</p>
        <Submit>{t('create')}</Submit>
      </ActionForm>
    </PublicCard>
  );
}
