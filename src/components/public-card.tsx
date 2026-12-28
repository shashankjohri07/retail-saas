import { Store } from 'lucide-react';
import type { ReactNode } from 'react';

/** Centred card used before someone is inside a business. */
export function PublicCard({ title, wide, children, footer }: { title: string; wide?: boolean; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center bg-neutral-50 px-4 pt-[14vh] pb-10">
      <span className="grid size-10 place-items-center rounded-xl bg-neutral-900 text-white"><Store size={20} /></span>
      <h1 className="mt-4 mb-6 text-center">{title}</h1>
      <div className={`panel w-full p-6 shadow-sm ${wide ? 'max-w-xl' : 'max-w-[352px]'}`}>{children}</div>
      {footer && <div className="mt-5 text-center text-neutral-600">{footer}</div>}
    </main>
  );
}
