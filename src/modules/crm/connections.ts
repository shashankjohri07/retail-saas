import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { invoices, leads, payments, salesDocs } from '@/db/schema';
import { act, type Caller } from '@/modules/platform';

export type Linked = { id: string; number: string | null; status: string; total: number };
export type Root = 'lead' | 'customer' | 'quotation' | 'order';
export type Connections = Partial<Record<'lead' | 'quotations' | 'orders' | 'invoices' | 'payments', Linked[]>>;

/** Every document linked to one record, grouped, showing only the kinds the person may read. */
export const connectionsOf = (caller: Caller, root: Root, id: string) =>
  act(caller, null, async ({ tx, permissions }) => {
    const out: Connections = {};
    const docs = (kind: 'quotation' | 'order', where: ReturnType<typeof eq> | ReturnType<typeof or>) =>
      tx.select({ id: salesDocs.id, number: salesDocs.number, status: salesDocs.status, total: salesDocs.total })
        .from(salesDocs).where(and(eq(salesDocs.kind, kind), where)).orderBy(desc(salesDocs.createdAt));
    const bills = (where: ReturnType<typeof eq> | ReturnType<typeof inArray>) =>
      tx.select({ id: invoices.id, number: invoices.number, status: invoices.status, total: invoices.total }).from(invoices).where(where).orderBy(desc(invoices.createdAt));
    const can = (p: string) => permissions.has(p);

    if (root === 'lead' || root === 'customer') {
      let customerId: string | null = id;
      if (root === 'lead') customerId = (await tx.select({ c: leads.customerId }).from(leads).where(eq(leads.id, id)))[0]?.c ?? null;
      const match = root === 'lead' ? (customerId ? or(eq(salesDocs.leadId, id), eq(salesDocs.customerId, customerId)) : eq(salesDocs.leadId, id)) : eq(salesDocs.customerId, id);
      if (root === 'customer' && can('lead.read')) {
        out.lead = (await tx.select({ id: leads.id, number: leads.name, status: leads.status }).from(leads).where(eq(leads.customerId, id))).map((l) => ({ ...l, total: 0 }));
      }
      if (can('quotation.read')) out.quotations = await docs('quotation', match);
      if (can('sales_order.read')) out.orders = await docs('order', match);
      if (can('invoice.read')) out.invoices = customerId ? await bills(eq(invoices.customerId, customerId)) : [];
      if (can('payment.read')) {
        out.payments = customerId
          ? (await tx.select({ id: payments.id, number: payments.number, status: payments.status, total: payments.amount }).from(payments).where(eq(payments.partyId, customerId)).orderBy(desc(payments.createdAt)))
          : [];
      }
      return out;
    }

    const [doc] = await tx.select().from(salesDocs).where(eq(salesDocs.id, id));
    if (!doc) return out;
    if (doc.leadId && can('lead.read')) {
      out.lead = (await tx.select({ id: leads.id, number: leads.name, status: leads.status }).from(leads).where(eq(leads.id, doc.leadId))).map((l) => ({ ...l, total: 0 }));
    }
    if (root === 'quotation' && can('sales_order.read')) out.orders = await docs('order', eq(salesDocs.sourceId, id));
    if (root === 'order' && can('quotation.read')) out.quotations = doc.sourceId ? await docs('quotation', eq(salesDocs.id, doc.sourceId)) : [];
    // A quotation's invoices include those billed through its sales orders.
    const via = root === 'quotation' ? (await tx.select({ id: salesDocs.id }).from(salesDocs).where(eq(salesDocs.sourceId, id))).map((o) => o.id) : [];
    if (can('invoice.read')) out.invoices = await bills(inArray(invoices.sourceId, [id, ...via]));
    return out;
  });
