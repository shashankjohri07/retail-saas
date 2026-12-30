'use client';

import { Printer, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { Suggest, type Found } from '@/components/suggest';
import { code128B } from '@/lib/barcode';
import { moneyFormat } from '@/lib/money';

type Item = { id: string; name: string; sku: string; barcode: string | null; price: number };
type Layout = 'a4_21' | 'a4_14' | 'thermal_50';

const LAYOUTS: Record<Layout, { cols: number; perPage: number; w: string; h: string; page: string }> = {
  // Avery-style A4 label sheets (standard sizes).
  a4_21: { cols: 3, perPage: 21, w: '63.5mm', h: '38.1mm', page: 'A4' },
  a4_14: { cols: 2, perPage: 14, w: '99.1mm', h: '38.1mm', page: 'A4' },
  // Continuous thermal roll — one label per feed.
  thermal_50: { cols: 1, perPage: 1, w: '50mm', h: '30mm', page: '50mm 30mm' },
};

/** Builds a barcode SVG at a target width. Bar width derived from pattern length. */
function Barcode({ text, height = 32 }: { text: string; height?: number }) {
  const bars = useMemo(() => code128B(text || ''), [text]);
  const width = bars.length;
  const rects: { x: number; w: number }[] = [];
  let x = 0;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i] === '1') {
      let w = 1;
      while (bars[i + 1] === '1') { w++; i++; }
      rects.push({ x, w });
      x += w;
    } else {
      let w = 1;
      while (bars[i + 1] === '0') { w++; i++; }
      x += w;
    }
  }
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block' }}>
      {rects.map((r, i) => <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="#000" />)}
    </svg>
  );
}

export function LabelPrinter({ items, currency, locale, tradeName }: {
  items: Item[]; currency: string; locale: string; tradeName: string;
}) {
  const t = useTranslations();
  const money = moneyFormat(currency, locale);
  const [picks, setPicks] = useState<{ item: Item; qty: number }[]>([]);
  const [layout, setLayout] = useState<Layout>('a4_21');
  const [showPrice, setShowPrice] = useState(true);
  const [showName, setShowName] = useState(true);

  const add = (item: Item) => setPicks((cur) => {
    const same = cur.findIndex((p) => p.item.id === item.id);
    if (same >= 0) return cur.map((p, i) => (i === same ? { ...p, qty: p.qty + 1 } : p));
    return [...cur, { item, qty: 1 }];
  });
  const change = (id: string, qty: number) => setPicks((cur) => cur.map((p) => (p.item.id === id ? { ...p, qty: Math.max(0, Math.round(qty)) } : p)).filter((p) => p.qty > 0));
  const remove = (id: string) => setPicks((cur) => cur.filter((p) => p.item.id !== id));

  // Item lookup uses the preloaded POS catalog filtered client-side.
  const search = async (text: string): Promise<Found<Item>> => {
    const q = text.trim().toLowerCase();
    if (!q) return { items: [] };
    const matches = items.filter((i) => i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q) || (i.barcode ?? '').toLowerCase().includes(q)).slice(0, 8);
    return { items: matches };
  };

  // Expand picks into a flat list of labels for the print grid.
  const labels = picks.flatMap((p) => Array.from({ length: p.qty }, () => p.item));
  const spec = LAYOUTS[layout];

  return (
    <Page crumbs={[{ label: t('nav.stock') }, { label: t('nav.items'), href: '/app/items' }, { label: t('labels.title') }]} title={t('labels.title')}
      actions={
        <>
          <button className="btn-quiet no-print" onClick={() => setPicks([])} disabled={!picks.length}>{t('ui.clear')}</button>
          <button className="btn no-print" onClick={() => window.print()} disabled={!labels.length}><Printer size={14} />{t('print.print')} ({labels.length})</button>
        </>
      }>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff; }
          @page { size: ${spec.page}; margin: ${layout === 'thermal_50' ? '0' : '5mm'}; }
        }
        .label-sheet { display: grid; grid-template-columns: repeat(${spec.cols}, 1fr); gap: 0; }
        .label-cell { width: ${spec.w}; height: ${spec.h}; box-sizing: border-box; padding: 2mm; display: flex; flex-direction: column; justify-content: center; font-family: 'Inter', system-ui, sans-serif; color: #000; }
        .label-name { font-size: 9px; font-weight: 600; line-height: 1.1; margin-bottom: 1mm; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
        .label-brand { font-size: 7px; color: #555; text-align: center; margin-bottom: 1mm; }
        .label-code { font-family: 'Courier New', monospace; font-size: 8px; text-align: center; letter-spacing: 1px; margin-top: 0.5mm; }
        .label-price { font-size: 11px; font-weight: 700; text-align: center; margin-top: 1mm; }
        @media screen { .label-cell { border: 1px dashed #d4d4d4; } }
      `}</style>
      <div className="panel no-print">
        <div className="section">
          <h2>{t('labels.pickItems')}</h2>
          <Suggest<Item> label={t('labels.pickItems')} search={search} onPick={add}
            show={(i) => ({ title: i.name, detail: `${i.sku}${i.barcode ? ` · ${i.barcode}` : ''}` })} />
          {picks.length > 0 && (
            <table className="w-full text-sm mt-2">
              <thead className="text-xs text-neutral-500"><tr>
                <th className="py-1 text-start font-normal">{t('billing.item')}</th>
                <th className="py-1 text-end font-normal">{t('labels.qty')}</th>
                <th className="w-10" />
              </tr></thead>
              <tbody>
                {picks.map((p) => (
                  <tr key={p.item.id} className="border-t border-neutral-100">
                    <td className="py-1.5">{p.item.name}<span className="ms-2 text-xs text-neutral-500">{p.item.sku}</span></td>
                    <td className="py-1.5 text-end"><input inputMode="numeric" className="input !mt-0 !h-7 !w-20 text-end" value={p.qty} onChange={(e) => change(p.item.id, parseInt(e.target.value) || 0)} /></td>
                    <td className="py-1.5 text-end"><button className="rounded p-1 text-neutral-500 hover:bg-neutral-100 hover:text-red-700" onClick={() => remove(p.item.id)}><X size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="section">
          <h2>{t('labels.layout')}</h2>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
            <label>{t('labels.sheet')}
              <Select value={layout} onChange={(v) => setLayout(v as Layout)}
                options={[
                  { value: 'a4_21', label: t('labels.a4_21') },
                  { value: 'a4_14', label: t('labels.a4_14') },
                  { value: 'thermal_50', label: t('labels.thermal_50') },
                ]} />
            </label>
            <label className="check !mt-5"><input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />{t('labels.showName')}</label>
            <label className="check !mt-5"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />{t('labels.showPrice')}</label>
          </div>
          <p className="text-xs text-neutral-500">{t('labels.layoutHelp')}</p>
        </div>
      </div>
      {labels.length > 0 && (
        <div className="label-sheet">
          {labels.map((item, i) => {
            const code = item.barcode || item.sku;
            return (
              <div key={`${item.id}-${i}`} className="label-cell">
                <div className="label-brand">{tradeName}</div>
                {showName && <div className="label-name">{item.name}</div>}
                <Barcode text={code} height={34} />
                <div className="label-code">{code}</div>
                {showPrice && <div className="label-price">{money(item.price)}</div>}
              </div>
            );
          })}
        </div>
      )}
    </Page>
  );
}
