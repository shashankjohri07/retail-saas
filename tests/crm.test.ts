import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '@/lib/id';
import * as crm from '@/modules/crm';
import * as p from '@/modules/platform';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { migrate } from '../scripts/migrate';

const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
const none = { discountType: 'percent' as const, discountValue: 0 };

async function shop() {
  const userId = newId();
  await admin`insert into auth_user (id, name, email, email_verified) values (${userId}, 'owner', ${`${userId}@example.test`}, true)`;
  const a: p.Caller = { userId, businessId: await p.createBusiness(userId, { name: 'CRM', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' }) };
  const branchId = (await selling.billingBranches(a))[0]!.id;
  const item = { name: 'Phone', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '18' };
  const phone = await stock.saveItem(a, item);
  await stock.postOpeningStock(a, { branchId, lines: [{ itemId: phone, qty: 20 }] });
  const reprice = (price: string) => stock.saveItem(a, { ...item, price }, phone);
  return { a, branchId, phone, reprice };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const lead = (a: p.Caller) => crm.saveLead(a, { name: 'Suresh', company: 'Suresh Traders', phone: '9800000000' });
/** 2 phones at Rs 100 + 18% = Rs 236. */
async function quote(s: Shop, leadId: string, submit = true) {
  const id = newId();
  await crm.saveDoc(s.a, { id, kind: 'quotation', branchId: s.branchId, leadId, customerId: null, ...none, lines: [{ itemId: s.phone, qty: 2, ...none }], expectedTotal: 23600 }, submit);
  return id;
}

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
});

describe('leads', () => {
  it('becomes a customer once, and stays converted', async () => {
    const s = await shop();
    const id = await lead(s.a);
    const first = await crm.convertLead(s.a, id);
    expect(await crm.convertLead(s.a, id)).toBe(first);
    expect((await selling.getCustomer(s.a, first))!.name).toBe('Suresh Traders');
    await crm.saveLead(s.a, { name: 'Suresh', status: 'lost' }, id);
    expect((await crm.getLead(s.a, id))!.status).toBe('converted');
  });
});

describe('quotation to order to invoice', () => {
  it('keeps the quoted rate after the item price changes', async () => {
    const s = await shop();
    const leadId = await lead(s.a);
    const q = await quote(s, leadId);
    expect((await crm.getDoc(s.a, 'quotation', q))!.doc).toMatchObject({ number: 'QTN-00001', status: 'submitted', total: 23600 });
    await s.reprice('150');
    const order = await crm.orderFromQuotation(s.a, q);
    const { doc } = (await crm.getDoc(s.a, 'order', order))!;
    expect(doc).toMatchObject({ status: 'draft', total: 23600, sourceId: q });
    await crm.saveDoc(s.a, { id: order, kind: 'order', branchId: s.branchId, leadId: null, customerId: doc.customerId, ...none, lines: [{ itemId: s.phone, qty: 2, ...none }], expectedTotal: 23600 }, true);
    const bill = await crm.invoiceFromDoc(s.a, 'order', order);
    const draft = (await selling.getInvoice(s.a, bill))!;
    expect(draft.lines[0]!.item.price).toBe(10000);
    await selling.saveInvoice(s.a, { id: bill, branchId: s.branchId, customerId: draft.customer!.id, ...none, lines: [{ itemId: s.phone, qty: 2, ...none }], expectedTotal: 23600 }, true);
    expect((await selling.getInvoice(s.a, bill))!.invoice).toMatchObject({ status: 'submitted', total: 23600 });
  });
  it('lists every linked document on the lead, the quotation and the customer', async () => {
    const s = await shop();
    const leadId = await lead(s.a);
    const q = await quote(s, leadId);
    const order = await crm.orderFromQuotation(s.a, q);
    const bill = await crm.invoiceFromDoc(s.a, 'quotation', q);
    const forLead = await crm.connectionsOf(s.a, 'lead', leadId);
    expect([forLead.quotations!.map((r) => r.id), forLead.orders!.map((r) => r.id), forLead.invoices!.map((r) => r.id)]).toEqual([[q], [order], [bill]]);
    const forQuote = await crm.connectionsOf(s.a, 'quotation', q);
    expect([forQuote.lead![0]!.id, forQuote.orders![0]!.id, forQuote.invoices![0]!.id]).toEqual([leadId, order, bill]);
    const customerId = (await crm.getLead(s.a, leadId))!.customerId!;
    expect((await crm.connectionsOf(s.a, 'customer', customerId)).quotations!.map((r) => r.id)).toEqual([q]);
  });
  it('shows an invoice billed through the order on the quotation too', async () => {
    const s = await shop();
    const q = await quote(s, await lead(s.a));
    const order = await crm.orderFromQuotation(s.a, q);
    const { doc } = (await crm.getDoc(s.a, 'order', order))!;
    await crm.saveDoc(s.a, { id: order, kind: 'order', branchId: s.branchId, leadId: null, customerId: doc.customerId, ...none, lines: [{ itemId: s.phone, qty: 2, ...none }], expectedTotal: 23600 }, true);
    const bill = await crm.invoiceFromDoc(s.a, 'order', order);
    expect((await crm.connectionsOf(s.a, 'quotation', q)).invoices!.map((r) => r.id)).toEqual([bill]);
  });
  it('does not move stock or touch the books', async () => {
    const s = await shop();
    await quote(s, await lead(s.a));
    const [row] = await admin`select count(*)::int as n from journal_entries where business_id = ${s.a.businessId}`;
    expect(row!.n).toBe(0);
    expect((await stock.stockOf(s.a, s.phone)).reduce((n, r) => n + Number(r.qty), 0)).toBe(20);
  });
  it('freezes a submitted quotation and orders only from a submitted one', async () => {
    const s = await shop();
    const leadId = await lead(s.a);
    const q = await quote(s, leadId);
    await expect(quote(s, leadId, false).then(() => crm.saveDoc(s.a, { id: q, kind: 'quotation', branchId: s.branchId, leadId, customerId: null, ...none, lines: [{ itemId: s.phone, qty: 2, ...none }], expectedTotal: 23600 }, false))).rejects.toThrow('notDraft');
    await expect(crm.orderFromQuotation(s.a, await quote(s, leadId, false))).rejects.toThrow('notFound');
  });
});

describe('crm tenant isolation', () => {
  it('hides another shop’s leads and quotations', async () => {
    const [mine, theirs] = [await shop(), await shop()];
    const leadId = await lead(mine.a);
    const q = await quote(mine, leadId);
    expect(await crm.getLead(theirs.a, leadId)).toBeNull();
    expect(await crm.getDoc(theirs.a, 'quotation', q)).toBeNull();
    await expect(crm.convertLead(theirs.a, leadId)).rejects.toThrow('notFound');
    await expect(crm.invoiceFromDoc(theirs.a, 'quotation', q)).rejects.toThrow('notFound');
    expect(await crm.connectionsOf(theirs.a, 'lead', leadId)).toMatchObject({ quotations: [], orders: [], invoices: [] });
  });
});

describe('roles made before CRM', () => {
  it('get the permissions once, and an Owner can take them away for good', async () => {
    const s = await shop();
    const cashier = async () => (await p.listRoles(s.a)).find((r) => r.name === 'Cashier')!.permissions;
    const strip = () => admin`update roles set permissions = array['invoice.read','invoice.create'] where business_id = ${s.a.businessId} and name = 'Cashier'`;
    await strip();
    await admin`delete from schema_backfills where name = 'crm_role_permissions'`;
    await migrate(process.env.DATABASE_ADMIN_URL!);
    expect(await cashier()).toEqual(expect.arrayContaining(['invoice.create', 'lead.create', 'quotation.submit', 'sales_order.submit']));
    expect(await cashier()).not.toContain('quotation.cancel');
    await strip();
    await migrate(process.env.DATABASE_ADMIN_URL!);
    expect(await cashier()).toEqual(['invoice.read', 'invoice.create']);
  });
});
