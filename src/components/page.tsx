import type { ReactNode } from 'react';
import { Crumbs, type Crumb } from './crumbs';

export function Page({ crumbs, title, indicator, actions, children, sidebar }: {
  crumbs: Crumb[]; title: ReactNode; indicator?: ReactNode; actions?: ReactNode; children: ReactNode; sidebar?: ReactNode;
}) {
  return (
    <>
      <Crumbs items={crumbs} />
      <div className="sticky top-12 z-10 flex min-h-12 flex-wrap items-center justify-between gap-2 bg-white py-2">
        <div className="flex min-w-0 items-center gap-2.5"><h1 className="truncate">{title}</h1>{indicator}</div>
        <div className="flex items-center gap-2">{actions}</div>
      </div>
      {sidebar ? (
        <div className="pb-10 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
          <div className="min-w-0 space-y-4">{children}</div>
          <aside className="mt-4 space-y-4 lg:sticky lg:top-24 lg:mt-0">{sidebar}</aside>
        </div>
      ) : (
        <div className="space-y-4 pb-10">{children}</div>
      )}
    </>
  );
}

const TONES = { green: 'bg-green-50 text-green-700', red: 'bg-red-50 text-red-700', orange: 'bg-orange-50 text-orange-700', gray: 'bg-neutral-100 text-neutral-600' };
export type Tone = keyof typeof TONES;

export function Indicator({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium before:size-1.5 before:rounded-full before:bg-current ${TONES[tone]}`}>{children}</span>;
}

export function Avatar({ name, size = 'size-6 text-[11px]' }: { name: string; size?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <span aria-hidden className={`inline-grid shrink-0 place-items-center rounded-full bg-amber-100 font-medium text-amber-800 ${size}`}>{initials}</span>;
}
