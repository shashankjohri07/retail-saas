import { dayFormat } from '@/lib/day';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PayProgress } from '@/components/pay-progress';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { billPayments } from '@/modules/selling';

/** Instalments received against a submitted bill. */
export async function BillPayments({ invoiceId }: { invoiceId: string }) {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.read')) return null;
  const found = await billPayments(caller, invoiceId);
  // A walk-in bill with no payment record was paid in cash at the counter; there is no balance to follow.
  if (!found || (!found.customerId && !found.payments.length)) return null;
  const money = moneyFormat(business.currency, business.locale);
  let left = found.total - found.returned;
  return (
    <section className="panel section" aria-label={t('payments.title')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <dl className="flex flex-wrap gap-6 tabular-nums">
          {[[t('payments.paid'), found.paid], ...(found.returned ? [[t('payments.returned'), found.returned]] : []), [t('payments.due'), found.due]].map(([label, value]) => (
            <div key={label}><dt className="text-xs text-neutral-500">{label}</dt><dd className="text-lg font-semibold text-neutral-900">{money(value as number)}</dd></div>
          ))}
        </dl>
        {found.due > 0 && found.customerId && can('payment.create') && (
          <Link className="btn" href={`/app/payments/new?party=${found.customerId}&bill=${invoiceId}`}>{t('payments.take')}</Link>
        )}
      </div>
      <PayProgress done={found.total - found.due} total={found.total} label={t(found.due ? 'payments.partly' : 'payments.full')} />
      {found.payments.length > 0 && (
        <table className="cards w-full tabular-nums">
          <thead className="text-xs text-neutral-500"><tr className="[&>th]:py-1 [&>th]:font-normal">
            <th className="text-start">{t('payments.date')}</th><th className="text-start">{t('payments.number')}</th><th className="text-start">{t('payments.mode')}</th>
            <th className="text-end">{t('payments.amount')}</th><th className="text-end">{t('payments.due')}</th>
          </tr></thead>
          <tbody>
            {found.payments.map((p) => {
              left -= p.amount;
              return (
                <tr key={p.id} className="border-t border-neutral-100 [&>td]:py-1.5">
                  <td data-label={t('payments.date')}>{dayFormat(business.locale)(p.date)}</td>
                  <td data-label={t('payments.number')}><Link className="link" href={`/app/payments/${p.id}`}>{p.number}</Link></td>
                  <td data-label={t('payments.mode')}>{(p.parts ?? [{ mode: p.mode, amount: p.amount }]).map((x) => (p.parts ? `${t(`payments.modes.${x.mode}`)} ${money(x.amount)}` : t(`payments.modes.${x.mode}`))).join(' + ')}</td>
                  <td data-label={t('payments.amount')} className="text-end">{money(p.amount)}</td>
                  <td data-label={t('payments.due')} className="text-end">{money(Math.max(0, left))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
