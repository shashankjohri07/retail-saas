import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PayProgress } from '@/components/pay-progress';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { customerAccount } from '@/modules/selling';

const PATH = { bill: '/app/billing', return: '/app/returns', payment: '/app/payments' } as const;

/** The customer's udhaar book: newest entry first, each with the balance after it. */
export async function Khata({ customerId }: { customerId: string }) {
  const [t, { caller, can, business, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('payment.read')) return null;
  const { entries, billed, returned, paid, balance } = await customerAccount(caller, customerId);
  if (!entries.length) return null;
  const money = moneyFormat(business.currency, business.locale);
  return (
    <section className="panel section" aria-label={t('payments.khata')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-neutral-500">{t(balance < 0 ? 'payments.advance' : 'payments.udhaar')}</p>
          <p className="text-xl font-semibold text-neutral-900 tabular-nums">{money(Math.abs(balance))}</p>
        </div>
        {can('payment.create') && <Link className="btn" href={`/app/payments/new?party=${customerId}`}>{t('payments.take')}</Link>}
      </div>
      <PayProgress done={paid + returned} total={billed} label={t('payments.cleared', { paid: money(paid), billed: money(billed - returned) })} />
      <div className="max-h-80 overflow-auto">
        <table className="cards w-full tabular-nums">
          <thead className="text-xs text-neutral-500"><tr className="[&>th]:py-1 [&>th]:font-normal">
            <th className="text-start">{t('payments.date')}</th><th className="text-start">{t('payments.number')}</th>
            <th className="text-end">{t('payments.gave')}</th><th className="text-end">{t('payments.got')}</th><th className="text-end">{t('payments.balance')}</th>
          </tr></thead>
          <tbody>
            {[...entries].reverse().map((e) => (
              <tr key={`${e.kind}-${e.id}`} className="border-t border-neutral-100 [&>td]:py-1.5">
                <td data-label={t('payments.date')}>{date.format(e.at)}</td>
                <td data-label={t('payments.number')}><Link className="link" href={`${PATH[e.kind]}/${e.id}`}>{e.number}</Link></td>
                <td data-label={t('payments.gave')} className="text-end">{e.kind === 'bill' ? money(e.amount) : ''}</td>
                <td data-label={t('payments.got')} className="text-end">{e.kind === 'bill' ? '' : money(e.amount)}</td>
                <td data-label={t('payments.balance')} className="text-end">{money(e.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
