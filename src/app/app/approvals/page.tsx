import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ActionForm, Submit } from '@/components/action-form';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { listPendingApprovals } from '@/modules/selling';
import { approveInvoice, rejectInvoice } from '@/app/actions';

export default async function Approvals() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('invoice.approve')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listPendingApprovals(caller);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.selling') }, { label: t('nav.approvals') }]} title={t('nav.approvals')}>
      <p className="text-neutral-500">{t('approvals.help', { threshold: money(Number(business.approvalThreshold)) })}</p>
      {!rows.length && <p className="text-neutral-500">{t('approvals.empty')}</p>}
      {rows.length > 0 && (
        <ListView
          filterBy={1}
          columns={[t('billing.total'), t('nav.customers'), t('fields.branch'), t('approvals.actions')]}
          rows={rows.map((r) => ({
            key: r.id,
            cells: [
              { text: money(Number(r.total)), node: <Link className="link font-mono" href={`/app/billing/${r.id}`}>{money(Number(r.total))}</Link>, sort: String(r.total) },
              { text: r.customer ?? '' },
              { text: r.branch },
              { text: '', node: (
                <span className="flex gap-2">
                  <ActionForm action={approveInvoice}>
                    <input type="hidden" name="id" value={r.id} />
                    <Submit className="btn !h-7">{t('approvals.approve')}</Submit>
                  </ActionForm>
                  <ActionForm action={rejectInvoice}>
                    <input type="hidden" name="id" value={r.id} />
                    <Submit className="btn-quiet !h-7">{t('approvals.reject')}</Submit>
                  </ActionForm>
                </span>
              ) },
            ],
          }))}
        />
      )}
    </Page>
  );
}
