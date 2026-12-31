import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm, Submit } from '@/components/action-form';
import { Indicator, Page } from '@/components/page';
import { RecordSidebar } from '@/components/record-sidebar';
import { Timeline } from '@/components/timeline';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { getReturn } from '@/modules/selling';
import { cancelReturn } from '@/app/actions';
import { statusTone } from '@/lib/status';

export default async function ReturnDetail({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can, business }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('invoice.return')) return <p className="pt-6">{t('noAccess')}</p>;
  const row = await getReturn(caller, id);
  if (!row) notFound();
  const money = moneyFormat(business.currency, business.locale);
  const status = t(`billing.status.${row.ret.status}`);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.returns'), href: '/app/returns' }, { label: row.ret.number }]} title={row.ret.number}
      indicator={<Indicator tone={statusTone(row.ret.status)}>{status}</Indicator>}
      actions={row.ret.status === 'submitted' && can('invoice.read') && <Link className="btn-quiet" href={`/print/return/${id}`} target="_blank">{t('print.print')}</Link>}
      sidebar={<RecordSidebar entityType="return" entityId={id} />}>
      <div className="panel">
        <div className="section">
          <h2>{t('returns.against')}</h2>
          <p><Link className="link" href={`/app/billing/${row.invoice.id}`}>{row.invoice.number}</Link>
            {row.customer && <> · {row.customer.name}</>}</p>
          {row.ret.reason && <p className="text-neutral-600">{row.ret.reason}</p>}
        </div>
        <div className="section">
          <h2>{t('nav.returns')}</h2>
          <table className="w-full text-start">
            <thead className="text-start text-xs text-neutral-500"><tr>
              <th className="py-1 text-start font-normal">{t('billing.item')}</th>
              <th className="py-1 text-end font-normal">{t('billing.qty')}</th>
              <th className="py-1 text-end font-normal">{t('billing.total')}</th>
            </tr></thead>
            <tbody>
              {row.lines.map((l) => (
                <tr key={l.id} className="border-t border-neutral-100">
                  <td className="py-1.5">{l.name}<span className="ms-2 text-xs text-neutral-500">{l.sku}</span></td>
                  <td className="py-1.5 text-end font-mono">{Number(l.qty)} {l.unit}</td>
                  <td className="py-1.5 text-end font-mono">{money(Number(l.total))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-neutral-200 font-medium">
              <tr><td className="pt-2" colSpan={2}>{t('returns.total')}</td><td className="pt-2 text-end font-mono">{money(Number(row.ret.total))}</td></tr>
            </tfoot>
          </table>
        </div>
      </div>
      {row.ret.status === 'submitted' && can('invoice.return') && (
        <ActionForm action={cancelReturn} className="mt-3">
          <input type="hidden" name="id" value={row.ret.id} />
          <Submit className="btn-danger">{t('returns.cancel')}</Submit>
        </ActionForm>
      )}
      <Timeline entityType="return" entityId={id} />
    </Page>
  );
}
