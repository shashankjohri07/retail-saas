import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cancelSalesDoc, deleteSalesDoc } from '@/app/actions';
import { ActionsMenu } from '@/components/actions-menu';
import { Connections } from '@/components/connections';
import { CreateMenu } from '@/components/create-menu';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { RecordSidebar } from '@/components/record-sidebar';
import { RecordTabs } from '@/components/record-tabs';
import { Timeline } from '@/components/timeline';
import { newId } from '@/lib/id';
import { moneyFormat } from '@/lib/money';
import { pageContext } from '@/lib/page';
import { statusTone } from '@/lib/status';
import { DOC, getDoc, getLead, listDocs, listLeads, type DocKind } from '@/modules/crm';
import { billingBranches, customerCatalog } from '@/modules/selling';
import { posCatalog } from '@/modules/stock';
import { DocForm } from './doc-form';

export async function DocList({ kind }: { kind: DocKind }) {
  const [t, { caller, can, business, date }] = await Promise.all([getTranslations(), pageContext()]);
  const { type, path } = DOC[kind];
  if (!can(`${type}.read`)) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listDocs(caller, kind);
  const money = moneyFormat(business.currency, business.locale);
  const title = t(kind === 'quotation' ? 'nav.quotations' : 'nav.salesOrders');
  return (
    <Page crumbs={[{ label: t('nav.crm') }, { label: title }]} title={title}
      actions={can(`${type}.create`) && <Link className="btn" href={`${path}/new`}>+ {t(kind === 'quotation' ? 'crm.newQuotation' : 'crm.newOrder')}</Link>}>
      {!rows.length ? <p className="py-16 text-center text-neutral-500">{t('crm.emptyDocs')}</p> : (
        <ListView filterBy={1}
          columns={[t('crm.party_col'), t('crm.stage'), 'No.', t('billing.total'), t('reports.when')]}
          rows={rows.map((r) => {
            const status = t(`billing.status.${r.status}`);
            return {
              key: r.id, href: `${path}/${r.id}`,
              cells: [{ text: r.partyName ?? '' }, { text: status, node: <Indicator tone={statusTone(r.status)}>{status}</Indicator> }, { text: r.number ?? '' },
                { text: money(r.total), sort: String(r.total), align: 'end' as const }, { text: date.format(r.createdAt) }],
            };
          })} />
      )}
    </Page>
  );
}

/** The new and edit screens. Without `id` it is a new document, optionally for a lead. */
export async function DocPage({ kind, id, leadId, tab }: { kind: DocKind; id?: string; leadId?: string; tab?: string }) {
  const [t, { caller, can, business }] = await Promise.all([getTranslations(), pageContext()]);
  const { type, path } = DOC[kind];
  if (!can(`${type}.${id ? 'read' : 'create'}`)) return <p className="pt-6">{t('noAccess')}</p>;
  const found = id ? await getDoc(caller, kind, id) : null;
  if (id && !found) notFound();
  const [branches, customers, items, leads, lead] = await Promise.all([
    billingBranches(caller), customerCatalog(caller), posCatalog(caller, 'sales'),
    kind === 'quotation' && can('lead.read') ? listLeads(caller) : [],
    leadId && can('lead.read') ? getLead(caller, leadId) : null,
  ]);
  if (!branches.length) return <p className="pt-6">{t('billing.noBranch')}</p>;
  const doc = found?.doc;
  const parties = [
    ...customers.map((c) => ({ value: `customer:${c.id}`, label: c.name })),
    ...leads.filter((l) => !l.customerId).map((l) => ({ value: `lead:${l.id}`, label: `${l.company || l.name} (${t('crm.group.lead')})` })),
  ];
  const preset = lead ? (lead.customerId ? `customer:${lead.customerId}` : `lead:${lead.id}`) : '';
  const party = doc ? (doc.customerId ? `customer:${doc.customerId}` : `lead:${doc.leadId}`) : preset;
  const docId = id ?? newId();
  const values = {
    id: docId, kind, number: doc?.number ?? null, status: doc?.status ?? 'draft' as const, branchId: doc?.branchId ?? branches[0]!.id, party,
    validTill: doc?.validTill ?? '', awaitingApproval: doc?.awaitingApproval, discountType: doc?.discountType ?? 'percent' as const, discountValue: doc?.discountValue ?? 0,
    lines: (found?.lines ?? []).map((l) => ({
      item: { id: l.itemId, name: l.name, sku: l.sku, unit: l.unit, price: l.price, taxRate: l.taxRate }, qty: Number(l.qty), discountType: l.discountType, discountValue: l.discountValue,
    })),
  };
  // A saved draft keeps its own rates on screen only when it came from a quotation; otherwise today's prices apply.
  if (doc?.status === 'draft' && !doc.sourceId) {
    values.lines = values.lines.map((l) => ({ ...l, item: items.find((i) => i.id === l.item.id) ?? l.item }));
  }
  const base = id ? `${path}/${id}` : '';
  const create = doc?.status === 'submitted' && (
    <CreateMenu from={kind} id={docId} options={[
      ...(kind === 'quotation' && can('sales_order.create') ? [{ to: 'order' as const, label: t('crm.order') }] : []),
      ...(can('invoice.create') ? [{ to: 'invoice' as const, label: t('crm.invoice') }] : []),
    ]} />
  );
  const number = doc?.number ?? '';
  const menu = <>
    {create}
    <ActionsMenu items={[
      ...(doc?.status === 'submitted' && can(`${type}.cancel`) ? [{ label: t('crm.cancelDoc'), danger: true, confirm: t('crm.confirmCancel', { number }), action: cancelSalesDoc, fields: { id: docId, kind } }] : []),
      ...(doc?.status === 'draft' && can(`${type}.delete`) ? [{ label: t('actions.delete'), danger: true, confirm: t('crm.confirmDelete'), action: deleteSalesDoc, fields: { id: docId, kind } }] : []),
    ]} />
  </>;
  if (id && tab === 'connections') {
    return (
      <Page crumbs={[{ label: t('nav.crm') }, { label: t(kind === 'quotation' ? 'nav.quotations' : 'nav.salesOrders'), href: path }, { label: number || t('crm.draft') }]}
        title={number || t('crm.draft')} actions={create}>
        <RecordTabs base={base} active="connections" />
        <Connections root={kind} id={id} />
      </Page>
    );
  }
  return (
    <DocForm key={`${docId}-${doc?.status ?? 'new'}`} doc={values} isNew={!id} parties={parties} branches={branches} items={items}
      currency={doc?.currency ?? business.currency} locale={business.locale}
      canSave={can(`${type}.${id ? 'write' : 'create'}`)} canSubmit={can(`${type}.submit`)} menu={menu}
      tabs={id ? <RecordTabs base={base} active="details" /> : undefined}
      sidebar={id ? <RecordSidebar entityType={type} entityId={id} /> : undefined}
      after={id ? <Timeline entityType={type} entityId={id} /> : undefined} />
  );
}
