import { getTranslations } from 'next-intl/server';
import { deleteApprovalRule, saveApprovalRule } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { Page } from '@/components/page';
import { Select } from '@/components/select';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { APPROVAL_DOCS, approverRoles, listApprovalRules } from '@/modules/platform';

export default async function ApprovalRules() {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('settings.write')) return <p className="pt-6">{t('noAccess')}</p>;
  const [rules, roles] = await Promise.all([listApprovalRules(caller), approverRoles(caller)]);
  const money = moneyFormat(business.currency, business.locale);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('approvals.rules') }]} title={t('approvals.rules')}>
      <p className="text-neutral-500">{t('approvals.rulesHelp')}</p>
      <ActionForm action={saveApprovalRule} className="panel flex flex-wrap items-end gap-3 p-4">
        <label className="w-48">{t('approvals.document')}
          <Select name="docType" value="invoice" options={APPROVAL_DOCS.map((d) => ({ value: d, label: t(`recordTypes.${d}`) }))} />
        </label>
        <label className="w-40">{t('approvals.from', { currency: business.currency })}<input className="input" name="minTotal" inputMode="decimal" required placeholder="20000" /></label>
        <label className="w-48">{t('approvals.approver')}<Select name="roleId" value={roles[0]?.id ?? ''} options={roles.map((r) => ({ value: r.id, label: r.name }))} /></label>
        <label className="w-20">{t('approvals.step')}<input className="input" name="step" type="number" min="1" max="9" defaultValue="1" required /></label>
        <Submit className="btn">{t('approvals.addRule')}</Submit>
      </ActionForm>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[520px]">
          <thead><tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 [&>th]:px-3 [&>th]:py-2 [&>th]:text-start [&>th]:font-normal">
            <th>{t('approvals.document')}</th><th>{t('approvals.fromShort')}</th><th>{t('approvals.step')}</th><th>{t('approvals.approver')}</th><th aria-label={t('actions.remove')} />
          </tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-b border-neutral-100 last:border-b-0 [&>td]:h-11 [&>td]:px-3">
                <td>{t(`recordTypes.${r.docType}`)}</td><td className="tabular-nums">{money(r.minTotal)}</td><td>{r.step}</td><td>{r.role}</td>
                <td className="text-end">
                  <ActionForm action={deleteApprovalRule}>
                    <input type="hidden" name="id" value={r.id} />
                    <Submit className="btn-quiet !h-7">{t('actions.delete')}</Submit>
                  </ActionForm>
                </td>
              </tr>
            ))}
            {!rules.length && <tr><td colSpan={5} className="py-10 text-center text-neutral-500">{t('approvals.noRules')}</td></tr>}
          </tbody>
        </table>
      </div>
    </Page>
  );
}
