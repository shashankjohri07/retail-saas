import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { scoped } from '@/db/client';
import { auditLogs, branches, businesses, memberships, roles } from '@/db/schema';
import { newId } from '@/lib/id';
import * as p from '@/modules/platform';
import { isValidGstin } from '@/modules/platform/tax-id';
import * as selling from '@/modules/selling';
import { migrate } from '../scripts/migrate';

const base = { country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' };
const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
let a: p.Caller;
let b: p.Caller;

async function person(name: string) {
  const id = newId();
  const email = `${name}-${id}@example.test`.toLowerCase();
  await admin`insert into auth_user (id, name, email, email_verified) values (${id}, ${name}, ${email}, true)`;
  return { id, email };
}
const roleId = async (c: p.Caller, name: string) => (await p.listRoles(c)).find((r) => r.name === name)!.id;
async function join(owner: p.Caller, role: string, name = role) {
  const u = await person(name.replaceAll(' ', ''));
  const token = await p.invite(owner, { email: u.email, roleId: await roleId(owner, role) });
  await p.acceptInvitation(u.id, token);
  return { userId: u.id, businessId: owner.businessId };
}
const memberOf = async (c: p.Caller, userId: string) => (await p.listMembers(c)).find((m) => m.userId === userId)!;

beforeAll(async () => {
  await migrate(process.env.DATABASE_ADMIN_URL!);
  const [ua, ub] = [await person('asha'), await person('bilal')];
  a = { userId: ua.id, businessId: await p.createBusiness(ua.id, { name: 'Shop A', ...base }) };
  b = { userId: ub.id, businessId: await p.createBusiness(ub.id, { name: 'Shop B', ...base }) };
});

describe('tenant isolation', () => {
  it('rejects a caller who is not a member', async () => {
    await expect(p.listMembers({ userId: a.userId, businessId: b.businessId })).rejects.toThrow('notMember');
  });
  it('database hides other businesses even without a filter', async () => {
    const seen = await scoped(a, async (tx) => ({
      businesses: await tx.select().from(businesses),
      branches: await tx.select().from(branches),
      roles: await tx.select().from(roles),
      audit: await tx.select().from(auditLogs),
    }));
    expect(seen.businesses.map((r) => r.id)).toEqual([a.businessId]);
    for (const rows of [seen.branches, seen.roles, seen.audit]) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.businessId === a.businessId)).toBe(true);
    }
  });
  it('database refuses writes into another business', async () => {
    await expect(scoped(a, (tx) => tx.insert(branches).values({ id: newId(), businessId: b.businessId, name: 'x', type: 'store' })))
      .rejects.toThrow();
  });
  it('shows nothing when no business is set', async () => {
    expect(await scoped({}, (tx) => tx.select().from(memberships))).toEqual([]);
  });
  it('audit history cannot be rewritten by the app', async () => {
    await expect(scoped(a, (tx) => tx.delete(auditLogs))).rejects.toThrow();
  });
});

describe('roles and permissions', () => {
  it('enforces a custom role on the server', async () => {
    await p.saveRole(a, { name: 'Viewer', permissions: ['branch.read'] });
    const viewer = await join(a, 'Viewer');
    await expect(p.listBranches(viewer)).resolves.toHaveLength(1);
    await expect(p.createBranch(viewer, { name: 'N', type: 'store' })).rejects.toThrow('forbidden');
    await expect(p.listAudit(viewer)).rejects.toThrow('forbidden');
  });
  it('stops a user granting more than they hold', async () => {
    const manager = await join(a, 'Manager');
    const u = await person('new');
    await expect(p.invite(manager, { email: u.email, roleId: await roleId(a, 'Owner') })).rejects.toThrow('escalation');
    const owner = await memberOf(a, a.userId);
    await expect(p.updateMember(manager, owner.id, { status: 'blocked' })).rejects.toThrow('escalation');
  });
  it('limits a user to their branches', async () => {
    const cashier = await join(a, 'Cashier');
    await p.createBranch(a, { name: 'Second', type: 'warehouse' });
    const [first] = await p.listBranches(a);
    await p.updateMember(a, (await memberOf(a, cashier.userId)).id, { branchIds: [first!.id] });
    await expect(p.listBranches(cashier)).resolves.toHaveLength(1);
  });
  it('edits only branches of this business', async () => {
    const [mine] = await p.listBranches(a);
    const [foreign] = await p.listBranches(b);
    await p.updateBranch(a, mine!.id, { name: 'Renamed', type: 'store' });
    expect((await p.listBranches(a)).some((x) => x.name === 'Renamed')).toBe(true);
    await expect(p.updateBranch(a, foreign!.id, { name: 'Hack', type: 'store' })).rejects.toThrow('notFound');
  });
  it('rejects a branch from another business', async () => {
    const [foreign] = await p.listBranches(b);
    const u = await person('x');
    await expect(p.invite(a, { email: u.email, roleId: await roleId(a, 'Cashier'), branchIds: [foreign!.id] })).rejects.toThrow('invalid');
  });
  it('keeps at least one Owner, and allows transfer', async () => {
    const me = await memberOf(b, b.userId);
    await expect(p.updateMember(b, me.id, { status: 'removed' })).rejects.toThrow('lastOwner');
    const next = await join(b, 'Manager', 'successor');
    await p.updateMember(b, (await memberOf(b, next.userId)).id, { roleId: await roleId(b, 'Owner') });
    await expect(p.updateMember(b, me.id, { roleId: await roleId(b, 'Manager') })).resolves.toBeUndefined();
  });
  it('blocks a blocked user at once', async () => {
    const u = await join(a, 'Cashier', 'blocked');
    await p.updateMember(a, (await memberOf(a, u.userId)).id, { status: 'blocked' });
    await expect(p.listBranches(u)).rejects.toThrow('notMember');
  });
});

describe('permission manager', () => {
  const perms = async (id: string) => (await p.listRoles(a)).find((r) => r.id === id)!.permissions;
  it('ticks bring read with them, and removing read removes the rest', async () => {
    await p.saveRole(a, { name: 'Ticks', permissions: [] });
    const id = await roleId(a, 'Ticks');
    await p.setPermission(a, id, 'customer.write', true);
    expect((await perms(id)).sort()).toEqual(['customer.read', 'customer.write']);
    await p.setPermission(a, id, 'customer.read', false);
    expect(await perms(id)).toEqual([]);
  });
  it('controls customers for a live user', async () => {
    await p.saveRole(a, { name: 'Desk', permissions: ['branch.read'] });
    const desk = await join(a, 'Desk');
    const id = await roleId(a, 'Desk');
    await expect(selling.listCustomers(desk)).rejects.toThrow('forbidden');
    await p.setPermission(a, id, 'customer.read', true);
    await expect(selling.listCustomers(desk)).resolves.toBeDefined();
    await expect(selling.saveCustomer(desk, { name: 'X', type: 'company' })).rejects.toThrow('forbidden');
    await p.setPermission(a, id, 'customer.create', true);
    await expect(selling.saveCustomer(desk, { name: 'X', type: 'company' })).resolves.toBeTruthy();
  });
  it('refuses to edit Owner, or to give more than you hold', async () => {
    await expect(p.setPermission(a, await roleId(a, 'Owner'), 'customer.read', false)).rejects.toThrow('forbidden');
    await p.saveRole(a, { name: 'Role editor', permissions: ['role.write', 'branch.read'] });
    const editor = await join(a, 'Role editor');
    await expect(p.setPermission(editor, await roleId(a, 'Role editor'), 'settings.write', true)).rejects.toThrow('escalation');
  });
});

describe('customers', () => {
  it('saves, updates, and stays inside its business', async () => {
    const id = await selling.saveCustomer(a, { name: ' Meena ', type: 'individual', phone: '', email: 'Meena@Example.test' });
    expect(await selling.getCustomer(a, id)).toMatchObject({ name: 'Meena', phone: null, email: 'meena@example.test' });
    expect(await selling.getCustomer(b, id)).toBeNull();
    await expect(selling.saveCustomer(b, { name: 'Hack', type: 'individual' }, id)).rejects.toThrow('notFound');
    await expect(selling.deleteCustomer(b, id)).rejects.toThrow('notFound');
    await selling.deleteCustomer(a, id);
    expect(await selling.getCustomer(a, id)).toBeNull();
  });
});

describe('invitations', () => {
  it('works once, and only for the invited email', async () => {
    const [invited, other] = [await person('inv'), await person('other')];
    const token = await p.invite(a, { email: invited.email, roleId: await roleId(a, 'Cashier') });
    await expect(p.acceptInvitation(other.id, token)).rejects.toThrow('inviteEmail');
    await p.acceptInvitation(invited.id, token);
    await expect(p.acceptInvitation(invited.id, token)).rejects.toThrow('inviteInvalid');
  });
});

describe('GST check', () => {
  const gstin = '27AAPFU0939F1ZV';
  it('validates the check character', () => {
    expect(isValidGstin(gstin)).toBe(true);
    expect(isValidGstin('27AAPFU0939F1ZA')).toBe(false);
  });
  it('records verified, failed and provider outage', async () => {
    const found = { lookup: async () => ({ legalName: 'L', tradeName: 'T', address: 'A' }) };
    expect(await p.verifyTaxId(a, gstin, found)).toBe('verified');
    expect(await p.verifyTaxId(a, gstin, { lookup: async () => null })).toBe('failed');
    expect(await p.verifyTaxId(a, gstin, { lookup: async () => { throw new Error('down'); } })).toBe('unverified');
  });
});

describe('GST lookup during setup', () => {
  const gstin = '27AAPFU0939F1ZV';
  const record = { legalName: 'L', tradeName: 'T', address: 'A' };
  it('returns details, not found, or unavailable', async () => {
    const u = await person('setup');
    expect(await p.lookupTaxId(u.id, ` ${gstin.toLowerCase()} `, { lookup: async () => record })).toEqual({ status: 'found', gstin, record });
    expect(await p.lookupTaxId(u.id, gstin, { lookup: async () => null })).toEqual({ status: 'notFound' });
    expect(await p.lookupTaxId(u.id, gstin, { lookup: async () => { throw new Error('down'); } })).toEqual({ status: 'unavailable', gstin });
    await expect(p.lookupTaxId(u.id, 'nonsense')).rejects.toThrow('gstin');
  });
  it('limits lookups per user', async () => {
    const u = await person('eager');
    const provider = { lookup: async () => record };
    for (let i = 0; i < 10; i++) await p.lookupTaxId(u.id, gstin, provider);
    await expect(p.lookupTaxId(u.id, gstin, provider)).rejects.toThrow('tooMany');
  });
  it('keeps a typed address, found or not', async () => {
    const u = await person('typed');
    const c = { userId: u.id, businessId: await p.createBusiness(u.id, { name: 'Typed', ...base, address: 'My street' }) };
    await p.verifyTaxId(c, gstin, { lookup: async () => null });
    expect((await p.getBusiness(c)).address).toBe('My street');
    await p.verifyTaxId(c, gstin, { lookup: async () => record });
    expect(await p.getBusiness(c)).toMatchObject({ address: 'My street', legalName: 'L', taxStatus: 'verified' });
  });
});

describe('platform admin', () => {
  it('is required, and suspension locks the business', async () => {
    const boss = await person('boss');
    await expect(p.listAllBusinesses(boss.id)).rejects.toThrow('forbidden');
    await admin`insert into platform_admins values (${boss.id})`;
    await p.setBusinessStatus(boss.id, b.businessId, 'suspended');
    await expect(p.getBusiness(b)).rejects.toThrow('suspended');
    await p.setBusinessStatus(boss.id, b.businessId, 'active');
  });
  it('database role cannot read inside a business', async () => {
    const sql = postgres(process.env.DATABASE_PLATFORM_URL!, { max: 1 });
    await expect(sql`select * from branches`).rejects.toThrow('permission denied');
    await sql.end();
  });
});
