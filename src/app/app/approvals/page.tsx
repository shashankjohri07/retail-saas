import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { approveDocument, rejectDocument } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { approvalQueue } from '@/modules/crm';

const PATHS = { invoice: '/app/billing', quotation: '/app/quotations', sales_order: '/app/sales-orders' };

export default async function Approvals() {
  const [t, { caller, can, business, date }] = await Promise.all([getTranslations(), pageContext()]);
  const rows = await approvalQueue(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.approvals') }]} title={t('nav.approvals')}
      actions={can('settings.write') && <Link className="btn-quiet" href="/app/approval-rules">{t('approvals.rules')}</Link>}>
      <p className="text-neutral-500">{t('approvals.queueHelp')}</p>
      {!rows.length && <p className="py-16 text-center text-neutral-500">{t('approvals.empty')}</p>}
      {rows.length > 0 && (
        <ListView filterBy={1}
          columns={[t('billing.total'), t('nav.customers'), t('approvals.document'), t('approvals.step'), t('reports.when'), t('approvals.actions')]}
          rows={rows.map((r) => ({
            key: r.id,
            cells: [
              { text: money(r.total), node: <Link className="link font-mono" href={`${PATHS[r.docType]}/${r.id}`}>{money(r.total)}</Link>, sort: String(r.total) },
              { text: r.party ?? t('billing.walkIn') },
              { text: t(`recordTypes.${r.docType}`) },
              { text: String(r.step) },
              { text: date.format(r.createdAt) },
              { text: '', node: (
                <span className="flex gap-2">
                  {([[approveDocument, 'approve', 'btn !h-7'], [rejectDocument, 'reject', 'btn-quiet !h-7']] as const).map(([action, label, className]) => (
                    <ActionForm key={label} action={action}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="docType" value={r.docType} />
                      <Submit className={className}>{t(`approvals.${label}`)}</Submit>
                    </ActionForm>
                  ))}
                </span>
              ) },
            ],
          }))} />
      )}
    </Page>
  );
}
