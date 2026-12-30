'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, useState, useTransition } from 'react';
import { deletePrintFormat, savePrintFormat } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { toast } from '@/components/toaster';
import { render } from '@/lib/template';

type Fmt = {
  id: string; name: string; appliesTo: 'invoice' | 'receipt' | 'return';
  isDefault: boolean; isSystem: boolean;
  bodyHtml: string; customCss: string;
  pageSize: 'a4' | 'thermal_80' | 'thermal_58'; marginMm: number;
};

/** Sample data for the live preview panel. Matches what buildInvoiceData() sends. */
const SAMPLE = {
  business: { tradeName: 'Popat Mobile', legalName: 'Popat Mobile Pvt Ltd', address: 'Ashiyana Phase 2', taxId: '29ABCDE1234F1Z5', logoUrl: '', printHeader: '', printFooter: 'Goods once sold will not be taken back.\nSubject to Lucknow jurisdiction.', declaration: 'We declare that this invoice shows the actual price of the goods described.' },
  invoice: { number: 'INV-00001', date: 'Dec 30, 2026', datetime: 'Dec 30, 2026 11:22 PM',
    subtotal: 15254237, discount: 0, hasDiscount: false, tax: 27457, hasTax: true,
    cgst: 1372881, sgst: 1372881, igst: 0, total: 18000000,
    words: 'INR One lakh eighty thousand only' },
  branch: { name: 'Main store' },
  customer: { name: 'Rahul Sharma', phone: '9876543210', address: '12 MG Road, Lucknow', taxId: '09AADCB2230M1ZT' },
  lines: [
    { index: 1, name: 'iPhone 18', sku: 'IPH18-256-BLK', hsn: '8517', qty: 1, unit: 'Nos', price: 15254237, taxPct: '18%', total: 18000000 },
  ],
};

function money(v: unknown): string {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return '';
  return '₹' + (n / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function FormatEditor({ initial, isNew }: { initial: Fmt; isNew?: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const [fmt, setFmt] = useState(initial);
  const [tab, setTab] = useState<'html' | 'css'>('html');
  const [pending, start] = useTransition();
  const [error, setError] = useState('');

  const previewHtml = useMemo(() => {
    try { return render(fmt.bodyHtml, SAMPLE, { money }); } catch (e) {
      return `<pre style="color:#b91c1c;padding:12px">Template error: ${(e as Error).message}</pre>`;
    }
  }, [fmt.bodyHtml]);

  const widthFor = fmt.pageSize === 'thermal_58' ? '54mm' : fmt.pageSize === 'thermal_80' ? '76mm' : '210mm';

  const save = () => start(async () => {
    if (!fmt.name.trim()) { setError(t('printFormats.nameRequired')); return; }
    const payload = {
      name: fmt.name.trim(), appliesTo: fmt.appliesTo, isDefault: fmt.isDefault,
      bodyHtml: fmt.bodyHtml, customCss: fmt.customCss || null,
      pageSize: fmt.pageSize, marginMm: fmt.marginMm,
    };
    const res = await savePrintFormat(payload, isNew ? undefined : fmt.id);
    if (res.error) { setError(t(`errors.${res.error}`)); return; }
    toast(t('saved'));
    if (isNew && res.id) router.push(`/app/print-formats/${res.id}`);
    else router.refresh();
  });

  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('printFormats.title'), href: '/app/print-formats' }, { label: fmt.name || t('printFormats.new') }]} title={fmt.name || t('printFormats.new')}
      actions={
        <>
          {!isNew && !fmt.isSystem && (
            <ActionForm action={deletePrintFormat}>
              <input type="hidden" name="id" value={fmt.id} />
              <Submit className="btn-danger">{t('actions.delete')}</Submit>
            </ActionForm>
          )}
          <button className="btn" disabled={pending} onClick={save}>{pending ? '...' : t('billing.save')}</button>
        </>
      }>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-2.5 text-red-700">{error}</p>}
      <div className="panel">
        <div className="section">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label>{t('printFormats.name')}
              <input className="input" value={fmt.name} onChange={(e) => setFmt({ ...fmt, name: e.target.value })} disabled={fmt.isSystem} />
            </label>
            <label>{t('printFormats.appliesTo')}
              <Select value={fmt.appliesTo} disabled={fmt.isSystem}
                onChange={(v) => setFmt({ ...fmt, appliesTo: v as Fmt['appliesTo'] })}
                options={[
                  { value: 'invoice', label: t('nav.billing') },
                  { value: 'receipt', label: t('nav.receipts') },
                  { value: 'return', label: t('nav.returns') },
                ]} />
            </label>
            <label>{t('printFormats.pageSize')}
              <Select value={fmt.pageSize}
                onChange={(v) => setFmt({ ...fmt, pageSize: v as Fmt['pageSize'] })}
                options={[
                  { value: 'a4', label: 'A4' },
                  { value: 'thermal_80', label: 'Thermal 80mm' },
                  { value: 'thermal_58', label: 'Thermal 58mm' },
                ]} />
            </label>
            <label>{t('printFormats.marginMm')}
              <input type="number" min={0} max={50} className="input" value={fmt.marginMm}
                onChange={(e) => setFmt({ ...fmt, marginMm: Math.min(50, Math.max(0, parseInt(e.target.value) || 0)) })} />
            </label>
          </div>
          <label className="check mt-3">
            <input type="checkbox" checked={fmt.isDefault} onChange={(e) => setFmt({ ...fmt, isDefault: e.target.checked })} />
            {t('printFormats.makeDefault')}
          </label>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_1fr] mt-3">
        <div className="panel">
          <div className="section !py-2">
            <div className="flex gap-1.5">
              <button type="button" className={tab === 'html' ? 'btn !h-7' : 'btn-quiet !h-7'} onClick={() => setTab('html')}>HTML</button>
              <button type="button" className={tab === 'css' ? 'btn !h-7' : 'btn-quiet !h-7'} onClick={() => setTab('css')}>CSS</button>
              <span className="ms-auto text-xs text-neutral-500">{t('printFormats.placeholdersHelp')}</span>
            </div>
          </div>
          <div className="section !pt-0">
            {tab === 'html' ? (
              <textarea className="input !h-[60vh] font-mono !text-[12px] !leading-[1.5]" value={fmt.bodyHtml}
                onChange={(e) => setFmt({ ...fmt, bodyHtml: e.target.value })} spellCheck={false} />
            ) : (
              <textarea className="input !h-[60vh] font-mono !text-[12px] !leading-[1.5]" value={fmt.customCss}
                onChange={(e) => setFmt({ ...fmt, customCss: e.target.value })} spellCheck={false} />
            )}
          </div>
        </div>
        <div className="panel">
          <div className="section !py-2 flex items-center justify-between">
            <h2 className="!text-sm">{t('printFormats.livePreview')}</h2>
            <span className="text-xs text-neutral-500">{t('printFormats.sampleData')}</span>
          </div>
          <div className="section !pt-0 overflow-auto">
            <div style={{ background: '#fff', padding: `${fmt.marginMm}mm`, maxWidth: widthFor, border: '1px solid #e5e5e5', margin: '0 auto', minHeight: '60vh' }}>
              <style dangerouslySetInnerHTML={{ __html: fmt.customCss || '' }} />
              <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}
