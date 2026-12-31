import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { listLeads } from '@/modules/crm';

export default async function Leads() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('lead.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listLeads(caller);
  return (
    <Page crumbs={[{ label: t('nav.crm') }, { label: t('nav.leads') }]} title={t('nav.leads')}
      actions={can('lead.create') && <Link className="btn" href="/app/leads/new">+ {t('crm.newLead')}</Link>}>
      {!rows.length ? <p className="py-16 text-center text-neutral-500">{t('crm.emptyLeads')}</p> : (
        <ListView add={can('lead.create') ? { label: t('crm.newLead'), href: '/app/leads/new' } : undefined} filterBy={1}
          columns={[t('crm.leadName'), t('crm.stage'), t('crm.company'), t('fields.phone'), t('crm.source')]}
          rows={rows.map((l) => {
            const status = t(`crm.status.${l.status}`);
            return {
              key: l.id, href: `/app/leads/${l.id}`,
              cells: [{ text: l.name }, { text: status, node: <Indicator tone={statusTone(l.status)}>{status}</Indicator> }, { text: l.company ?? '' }, { text: l.phone ?? '' }, { text: t(`crm.sources.${l.source}`) }],
            };
          })} />
      )}
    </Page>
  );
}
