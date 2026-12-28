'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { createBusiness, lookupTaxId } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { DetailFields, RegionFields } from '@/components/business-fields';
import { PublicCard } from '@/components/public-card';
import type { TaxLookup } from '@/modules/platform';

const INDIA = { country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' };

/** Setup wizard: GST number, then business details, then region. */
export function Setup() {
  const t = useTranslations('onboarding');
  const [slide, setSlide] = useState(0);
  const [result, setResult] = useState<TaxLookup | { status: 'manual' }>();
  const details = useRef<HTMLDivElement>(null);

  const start = (next: TaxLookup | { status: 'manual' }) => { setResult(next); setSlide(1); };
  const toRegion = () => {
    const invalid = details.current?.querySelector<HTMLInputElement>('input:invalid');
    if (invalid) invalid.reportValidity(); else setSlide(2);
  };

  const found = result?.status === 'found' ? result : undefined;
  const values = found && { name: found.record.tradeName || found.record.legalName, address: found.record.address, ...INDIA };
  return (
    <PublicCard wide title={t(`slides.${slide}`)} footer={
      <div className="flex justify-center gap-2" role="img" aria-label={t('step', { step: slide + 1 })}>
        {[0, 1, 2].map((i) => <span key={i} className={`size-2 rounded-full ${i === slide ? 'bg-neutral-900' : 'bg-neutral-300'}`} />)}
      </div>
    }>
      {slide === 0 && (
        <ActionForm action={lookupTaxId} onDone={(s) => s.lookup && start(s.lookup)} className="space-y-4">
          <p>{t('gstHelp')}</p>
          <label>{t('gstin')}<input className="input" name="gstin" required maxLength={15} autoFocus autoComplete="off" /></label>
          <div className="flex justify-between">
            <button type="button" className="btn-quiet" onClick={() => start({ status: 'manual' })}>{t('skip')}</button>
            <Submit>{t('fetch')}</Submit>
          </div>
        </ActionForm>
      )}
      {result && slide > 0 && (
        <ActionForm action={createBusiness} className="space-y-4">
          {'gstin' in result && <input type="hidden" name="gstin" value={result.gstin} />}
          <div hidden={slide !== 1} ref={details} className="space-y-4" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); toRegion(); } }}>
            <p role="status" className={found ? 'text-green-700' : ''}>{t(result.status)}</p>
            {found && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-neutral-50 p-3">
                <dt className="text-neutral-500">{t('gstin')}</dt><dd className="text-neutral-900">{found.gstin}</dd>
                <dt className="text-neutral-500">{t('legalName')}</dt><dd className="text-neutral-900">{found.record.legalName}</dd>
                <dd className="col-span-2 text-orange-700">{t('testData')}</dd>
              </dl>
            )}
            <DetailFields values={values} />
          </div>
          <div hidden={slide !== 2} className="space-y-4"><p>{t('regionHelp')}</p><RegionFields values={values} /></div>
          <div className="flex justify-between">
            <button type="button" className="btn-quiet" onClick={() => setSlide(slide - 1)}>{t('back')}</button>
            {slide === 1 ? <button key="next" type="button" className="btn" onClick={toRegion}>{t('next')}</button> : <Submit key="create">{t('create')}</Submit>}
          </div>
        </ActionForm>
      )}
    </PublicCard>
  );
}
