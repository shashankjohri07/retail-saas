import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Indicator } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { connectionsOf, type Connections as Groups, type Root } from '@/modules/crm';

const PATH: Record<keyof Groups, string> = { lead: '/app/leads', quotations: '/app/quotations', orders: '/app/sales-orders', invoices: '/app/billing', payments: '/app/payments' };

/** One card per kind of linked document, with how many there are. */
export async function Connections({ root, id }: { root: Root; id: string }) {
  const [t, { caller, business }] = await Promise.all([getTranslations(), pageContext()]);
  const groups = await connectionsOf(caller, root, id);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(Object.keys(groups) as (keyof Groups)[]).map((key) => {
        const rows = groups[key]!;
        return (
          <section key={key} className="panel p-4">
            <h2 className="mb-2 flex items-center gap-2">{t(`crm.group.${key}`)}<span className="rounded-full bg-neutral-100 px-2 text-xs text-neutral-600">{rows.length}</span></h2>
            {!rows.length && <p className="text-neutral-500">{t('ui.empty')}</p>}
            <ul className="divide-y divide-neutral-100">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-1.5">
                  <Link className="link" href={`${PATH[key]}/${r.id}`}>{r.number ?? t('billing.draft')}</Link>
                  <span className="flex items-center gap-3">
                    {key !== 'lead' && <span className="tabular-nums">{money(r.total)}</span>}
                    <Indicator tone={statusTone(r.status)}>{t(key === 'lead' ? `crm.status.${r.status}` : `billing.status.${r.status}`)}</Indicator>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
