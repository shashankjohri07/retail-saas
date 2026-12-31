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

async function person(name: string) {
  const id = newId();
  const email = `${name}-${id}@example.test`.toLowerCase();
  await admin`insert into auth_user (id, name, email, email_verified) values (${id}, ${name}, ${email}, true)`;
  return { id, email };
}
/** A shop with an owner, a manager and a cashier, one Rs 100 item, and a manager rule from Rs 150 for bills. */
async function shop() {
  const boss = await person('owner');
  const owner: p.Caller = { userId: boss.id, businessId: await p.createBusiness(boss.id, { name: 'Appr', country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' }) };
  const roles = await p.listRoles(owner);
  const role = (name: string) => roles.find((r) => r.name === name)!.id;
  const join = async (name: string): Promise<p.Caller> => {
    const u = await person(name);
    await p.acceptInvitation(u.id, await p.invite(owner, { email: u.email, roleId: role(name) }));
    return { userId: u.id, businessId: owner.businessId };
  };
  const [manager, cashier] = [await join('Manager'), await join('Cashier')];
  const branchId = (await selling.billingBranches(owner))[0]!.id;
  const item = await stock.saveItem(owner, { name: 'Phone', sku: newId(), barcode: '', unit: '', price: '100', taxRate: '0' });
  await stock.postOpeningStock(owner, { branchId, lines: [{ itemId: item, qty: 50 }] });
  const rule = (step: number, roleName: string, minTotal: number, docType: p.ApprovalDoc = 'invoice') =>
    p.saveApprovalRule(owner, { docType, minTotal, step, roleId: role(roleName) });
  await rule(1, 'Manager', 15000);
  const bill = (qty: number, id = newId()): selling.InvoiceInput => ({ id, branchId, customerId: null, ...none, lines: [{ itemId: item, qty, ...none }], expectedTotal: qty * 10000 });
  return { owner, manager, cashier, branchId, item, rule, role, bill };
}
const invoice = async (caller: p.Caller, id: string) => (await selling.getInvoice(caller, id))!.invoice;

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
});

describe('approval rules', () => {
  it('lets a small bill through and holds a big one until the named role approves', async () => {
    const s = await shop();
    const small = s.bill(1);
    await selling.saveInvoice(s.cashier, small, true);
    expect((await invoice(s.owner, small.id)).status).toBe('submitted');
    const big = s.bill(2);
    await selling.saveInvoice(s.cashier, big, true);
    expect(await invoice(s.owner, big.id)).toMatchObject({ status: 'draft', awaitingApproval: true });
    expect((await crm.approvalQueue(s.manager)).map((r) => r.id)).toEqual([big.id]);
    expect(await crm.approvalQueue(s.cashier)).toEqual([]);
    await expect(selling.decideInvoice(s.cashier, big.id, true)).rejects.toThrow('forbidden');
    await selling.decideInvoice(s.manager, big.id, true);
    expect(await invoice(s.owner, big.id)).toMatchObject({ status: 'submitted', approvedBy: s.manager.userId });
  });
  it('asks again when an approved bill is changed', async () => {
    const s = await shop();
    // A second step keeps the bill a draft after the first approval.
    await s.rule(2, 'Accountant', 15000);
    const big = s.bill(2);
    await selling.saveInvoice(s.cashier, big, true);
    await selling.decideInvoice(s.manager, big.id, true);
    expect((await invoice(s.owner, big.id)).awaitingApproval).toBe(true);
    await expect(selling.decideInvoice(s.manager, big.id, true)).rejects.toThrow('forbidden');
    await selling.saveInvoice(s.cashier, s.bill(3, big.id), true);
    expect((await crm.approvalQueue(s.manager)).map((r) => [r.id, r.step])).toEqual([[big.id, 1]]);
  });
  it('passes the steps a submitter’s own role covers', async () => {
    const s = await shop();
    const big = s.bill(2);
    await selling.saveInvoice(s.manager, big, true);
    expect((await invoice(s.owner, big.id)).status).toBe('submitted');
  });
  it('keeps a rejected bill as an editable draft', async () => {
    const s = await shop();
    const big = s.bill(2);
    await selling.saveInvoice(s.cashier, big, true);
    await selling.decideInvoice(s.manager, big.id, false);
    expect(await invoice(s.owner, big.id)).toMatchObject({ status: 'draft', awaitingApproval: false });
    await selling.saveInvoice(s.cashier, big, true);
    expect((await invoice(s.owner, big.id)).awaitingApproval).toBe(true);
  });
  it('holds quotations too', async () => {
    const s = await shop();
    await s.rule(1, 'Manager', 15000, 'quotation');
    const lead = await crm.saveLead(s.cashier, { name: 'Lead' });
    const id = newId();
    await crm.saveDoc(s.cashier, { id, kind: 'quotation', branchId: s.branchId, leadId: lead, customerId: null, ...none, lines: [{ itemId: s.item, qty: 2, ...none }], expectedTotal: 20000 }, true);
    expect((await crm.getDoc(s.owner, 'quotation', id))!.doc).toMatchObject({ status: 'draft', awaitingApproval: true });
    await crm.decideDoc(s.manager, 'quotation', id, true);
    expect((await crm.getDoc(s.owner, 'quotation', id))!.doc).toMatchObject({ status: 'submitted', number: 'QTN-00001' });
  });
  it('turns an old settings threshold into a bill rule once', async () => {
    const s = await shop();
    await admin`delete from approval_rules where business_id = ${s.owner.businessId}`;
    await admin`update businesses set approval_threshold = 500000 where id = ${s.owner.businessId}`;
    await admin`update roles set permissions = array_append(permissions, 'invoice.approve') where business_id = ${s.owner.businessId} and name = 'Manager'`;
    await admin`delete from schema_backfills where name = 'approval_rules_from_threshold'`;
    await migrate(process.env.DATABASE_ADMIN_URL!);
    expect((await p.listApprovalRules(s.owner)).map((r) => [r.docType, r.minTotal, r.role])).toEqual([['invoice', 500000, 'Manager']]);
    expect((await p.listRoles(s.owner)).find((r) => r.name === 'Manager')!.permissions).not.toContain('invoice.approve');
    await expect(p.deleteRole(s.owner, s.role('Manager'))).rejects.toThrow('roleInUse');
  });
});
