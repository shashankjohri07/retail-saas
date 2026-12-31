'use server';

import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ZodError } from 'zod';
import { auth } from '@/lib/auth';
import { AppError } from '@/lib/errors';
import { decimals, parseDecimal } from '@/lib/money';
import { sendMail } from '@/lib/mail';
import { BUSINESS_COOKIE, requireCaller, requireUser } from '@/lib/session';
import * as buying from '@/modules/buying';
import * as expensesMod from '@/modules/accounts/expenses';
import * as crm from '@/modules/crm';
import * as email from '@/modules/email';
import * as filesMod from '@/modules/files';
import * as p from '@/modules/platform';
import * as printing from '@/modules/print';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';
import { UPLOADS, type UploadType } from '@/modules/uploads';

export type State = { error?: string; detail?: string; ok?: boolean; link?: string; message?: string; lookup?: p.TaxLookup; upload?: p.UploadResult };

const text = (f: FormData, key: string) => String(f.get(key) ?? '');
const list = (f: FormData, key: string) => f.getAll(key).map(String);

async function run(fn: () => Promise<Omit<State, 'ok' | 'error'> | void>): Promise<State> {
  try {
    const result = await fn();
    // Scoped to the authenticated area: public routes and the platform tree don't share
    // this data, so revalidating '/' at layout level was extra work on every mutation.
    revalidatePath('/app', 'layout');
    return { ok: true, ...result };
  } catch (e) {
    if (e instanceof AppError) return { error: e.code, detail: e.detail };
    if (e instanceof ZodError) return { error: 'invalid' };
    throw e;
  }
}

const selectBusiness = async (id: string): Promise<void> => {
  (await cookies()).set(BUSINESS_COOKIE, id, { httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.NODE_ENV === 'production' });
};

const businessFields = (f: FormData) => ({
  name: text(f, 'name'), country: text(f, 'country'), currency: text(f, 'currency'), timezone: text(f, 'timezone'), locale: text(f, 'locale'), address: text(f, 'address'),
  printFormat: (text(f, 'printFormat') || undefined) as 'thermal_58' | 'thermal_80' | 'a4' | undefined,
  allowMultiCurrency: f.has('allowMultiCurrency') ? !!f.get('allowMultiCurrency') : undefined,
  logoUrl: text(f, 'logoUrl') || null,
  printHeader: text(f, 'printHeader') || null,
  printFooter: text(f, 'printFooter') || null,
  printDeclaration: text(f, 'printDeclaration') || null,
});

export async function createBusiness(_: State, f: FormData) {
  const user = await requireUser();
  const gstin = text(f, 'gstin').trim().toUpperCase();
  const state = await run(async () => {
    if (gstin && !p.isValidGstin(gstin)) throw new AppError('gstin');
    const businessId = await p.createBusiness(user.id, businessFields(f));
    await selectBusiness(businessId);
    if (gstin) await p.verifyTaxId({ userId: user.id, businessId }, gstin);
  });
  if (state.ok) redirect('/app');
  return state;
}
export async function updateBusiness(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    const fields = businessFields(f);
    await p.updateBusiness(c, fields);
    if (fields.printFormat) await printing.applyPaperSize(c, fields.printFormat);
  });
}
export async function verifyTaxId(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.verifyTaxId(c, text(f, 'gstin')); });
}
export async function saveBranch(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id');
  const data = { name: text(f, 'name'), type: text(f, 'type') as 'store' };
  const state = await run(() => (id ? p.updateBranch(c, id, data) : p.createBranch(c, data)));
  if (state.ok && !id) redirect('/app/branches');
  return state;
}
export async function archiveBranch(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.setBranchArchived(c, text(f, 'id'), text(f, 'archived') === 'true'); });
}
export async function saveRole(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  const state = await run(() => p.saveRole(c, { name: text(f, 'name'), permissions: list(f, 'permissions') as p.Permission[] }, id));
  if (state.ok && !id) redirect('/app/roles');
  return state;
}
export async function setPermission(roleId: string, permission: p.Permission, allowed: boolean) {
  const c = await requireCaller();
  return run(async () => { await p.setPermission(c, roleId, permission, allowed); });
}

export async function saveMaster(type: p.MasterType, _: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  let saved = '';
  const state = await run(async () => { saved = await p.saveMaster(c, type, { name: text(f, 'name') }, id); });
  if (state.ok && !id) redirect(`/app/${type === 'category' ? 'categories' : `${type}s`}/${saved}`);
  return state;
}
/** Inline quick-create for Select's "+ Create new" option: returns the new row's id + name,
 *  without a redirect, so the caller can select it immediately. */
export async function savePrintFormat(input: unknown, id?: string): Promise<{ id?: string; error?: string }> {
  try {
    const c = await requireCaller();
    const typed = input as Parameters<typeof printing.savePrintFormat>[1];
    const savedId = await printing.savePrintFormat(c, typed, id);
    return { id: savedId };
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
}
export async function deletePrintFormat(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await printing.deletePrintFormat(c, text(f, 'id')); });
  if (state.ok) redirect('/app/print-formats');
  return state;
}

export async function quickCreateMaster(type: p.MasterType, name: string): Promise<{ id: string; name: string } | { error: string }> {
  try {
    const c = await requireCaller();
    const id = await p.saveMaster(c, type, { name });
    return { id, name };
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
}

/** Minimal customer quick-create from the bill screen: just a name, individual type. */
export async function quickCreateCustomer(name: string): Promise<{ id: string; name: string } | { error: string }> {
  try {
    const c = await requireCaller();
    const id = await selling.saveCustomer(c, { name, type: 'individual' } as selling.CustomerInput);
    return { id, name };
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
}

/** Minimal supplier quick-create from the receipt screen. */
export async function quickCreateSupplier(name: string): Promise<{ id: string; name: string } | { error: string }> {
  try {
    const c = await requireCaller();
    const id = await buying.saveSupplier(c, { name, type: 'company' } as buying.SupplierInput);
    return { id, name };
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
}

/** Create an item inline from any picker: sales picker sets isSalesItem, purchase picker sets isPurchaseItem. */
export async function quickCreateItem(
  name: string, context: 'sales' | 'purchase',
): Promise<{ id: string; name: string; sku: string; unit: string; price: number; taxRate: number; barcode: string | null } | { error: string }> {
  try {
    const c = await requireCaller();
    return await stock.quickCreateItem(c, { name, context });
  } catch (e) {
    if (e instanceof AppError) return { error: e.code };
    throw e;
  }
}
export async function setMasterDisabled(type: p.MasterType, _: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.setMasterDisabled(c, type, text(f, 'id'), text(f, 'disabled') === 'true'); });
}
export async function deleteMaster(type: p.MasterType, _: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await p.deleteMaster(c, type, text(f, 'id')); });
  if (state.ok) redirect(`/app/${type === 'category' ? 'categories' : `${type}s`}`);
  return state;
}
export async function saveModules(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.updateModules(c, { stock: f.get('stock') === 'on', buying: f.get('buying') === 'on', accounts: f.get('accounts') === 'on', gst: f.get('gst') === 'on', crm: f.get('crm') === 'on' }); });
}
export async function saveOpeningStock(_: State, f: FormData) {
  const c = await requireCaller();
  const branchId = text(f, 'branchId');
  const itemIds = f.getAll('itemId').map(String);
  const qtys = f.getAll('qty').map((q) => Number(q));
  const lines = itemIds.map((itemId, i) => ({ itemId, qty: qtys[i] ?? 0 })).filter((l) => l.itemId && l.qty > 0);
  return run(async () => { await stock.postOpeningStock(c, { branchId, lines }); });
}

export async function saveCustomer(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  let saved = '';
  const state = await run(async () => {
    saved = await selling.saveCustomer(c, {
      name: text(f, 'name'), type: text(f, 'type') as 'individual', phone: text(f, 'phone'), email: text(f, 'email').trim(),
      taxId: text(f, 'taxId'), address: text(f, 'address'), notes: text(f, 'notes'),
    }, id);
  });
  if (state.ok && !id) redirect(`/app/customers/${saved}`);
  return state;
}
export async function setCustomerDisabled(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await selling.setCustomerDisabled(c, text(f, 'id'), text(f, 'disabled') === 'true'); });
}
export async function deleteCustomer(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await selling.deleteCustomer(c, text(f, 'id')); });
  if (state.ok) redirect('/app/customers');
  return state;
}
export async function saveSupplier(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  let saved = '';
  const state = await run(async () => {
    saved = await buying.saveSupplier(c, {
      name: text(f, 'name'), type: text(f, 'type') as 'individual', phone: text(f, 'phone'), email: text(f, 'email').trim(),
      taxId: text(f, 'taxId'), address: text(f, 'address'), notes: text(f, 'notes'),
    }, id);
  });
  if (state.ok && !id) redirect(`/app/suppliers/${saved}`);
  return state;
}
export async function setSupplierDisabled(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await buying.setSupplierDisabled(c, text(f, 'id'), text(f, 'disabled') === 'true'); });
}
export async function deleteSupplier(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await buying.deleteSupplier(c, text(f, 'id')); });
  if (state.ok) redirect('/app/suppliers');
  return state;
}
export async function findSuppliers(q: string) {
  const c = await requireCaller();
  return search(async () => ({ items: await buying.searchSuppliers(c, q) }));
}
export async function findPurchaseItems(q: string) {
  const c = await requireCaller();
  return search(() => stock.searchPurchaseItems(c, q));
}
export async function saveReceipt(input: buying.ReceiptInput, submit: boolean) {
  const c = await requireCaller();
  return run(async () => { await buying.saveReceipt(c, input, submit === true); });
}
export async function cancelReceipt(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await buying.cancelReceipt(c, text(f, 'id')); });
}
export async function deleteReceiptDraft(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await buying.deleteReceiptDraft(c, text(f, 'id')); });
  if (state.ok) redirect('/app/receipts');
  return state;
}

export async function savePayment(input: selling.PaymentInput, submit: boolean) {
  const c = await requireCaller();
  return run(async () => { await selling.savePayment(c, input, submit === true); });
}
export async function cancelPayment(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await selling.cancelPayment(c, text(f, 'id')); });
}
export async function deletePayment(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await selling.deletePayment(c, text(f, 'id')); });
  if (state.ok) redirect('/app/payments');
  return state;
}
export async function findOpenBills(partyType: 'customer' | 'supplier', partyId: string) {
  const c = await requireCaller();
  return search(async () => ({ items: await (partyType === 'supplier' ? selling.openReceipts(c, partyId) : selling.openInvoices(c, partyId)) }));
}

export async function saveExpense(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id');
  const state = await run(async () => {
    const { currency } = await p.getBusiness(c);
    await expensesMod.saveExpense(c, {
      id, branchId: text(f, 'branchId'), accountId: text(f, 'accountId'), amount: parseDecimal(text(f, 'amount'), decimals(currency)) ?? 0,
      mode: text(f, 'mode') as 'cash', spentOn: text(f, 'spentOn'), paidTo: text(f, 'paidTo'), reference: text(f, 'reference'), notes: text(f, 'notes'),
    });
  });
  if (state.ok) redirect(`/app/expenses/${id}`);
  return state;
}
export async function cancelExpense(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await expensesMod.cancelExpense(c, text(f, 'id')); });
}
export async function addExpenseCategory(name: string) {
  const c = await requireCaller();
  let made: { id: string; name: string } | undefined;
  const state = await run(async () => { made = await expensesMod.addExpenseCategory(c, name); });
  return made ?? { error: state.error ?? 'invalid' };
}

async function decide(f: FormData, approve: boolean) {
  const c = await requireCaller();
  const docType = text(f, 'docType'), id = text(f, 'id');
  return run(async () => {
    if (docType === 'invoice') await selling.decideInvoice(c, id, approve);
    else await crm.decideDoc(c, docType === 'quotation' ? 'quotation' : 'order', id, approve);
  });
}
export async function approveDocument(_: State, f: FormData) { return decide(f, true); }
export async function rejectDocument(_: State, f: FormData) { return decide(f, false); }

export async function saveApprovalRule(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    const business = await p.getBusiness(c);
    const minTotal = parseDecimal(text(f, 'minTotal') || '0', decimals(business.currency));
    if (minTotal === undefined) throw new AppError('invalid');
    await p.saveApprovalRule(c, { docType: text(f, 'docType') as p.ApprovalDoc, minTotal, step: Number(text(f, 'step')), roleId: text(f, 'roleId') });
  });
}
export async function deleteApprovalRule(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.deleteApprovalRule(c, text(f, 'id')); });
}

export async function saveReturn(input: selling.ReturnInput) {
  const c = await requireCaller();
  return run(async () => { await selling.saveReturn(c, input); });
}
export async function cancelReturn(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await selling.cancelReturn(c, text(f, 'id')); });
}

export async function saveItem(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  let saved = '';
  const state = await run(async () => {
    saved = await stock.saveItem(c, {
      name: text(f, 'name'), sku: text(f, 'sku'), barcode: text(f, 'barcode'),
      brandId: text(f, 'brandId') || null, categoryId: text(f, 'categoryId') || null,
      unit: text(f, 'unit'), description: text(f, 'description'), hsnCode: text(f, 'hsnCode'),
      isStockItem: f.get('isStockItem') === 'on', allowNegativeStock: f.get('allowNegativeStock') === 'on',
      isSalesItem: f.get('isSalesItem') === 'on', isPurchaseItem: f.get('isPurchaseItem') === 'on',
      price: text(f, 'price'), purchaseRate: text(f, 'purchaseRate'),
      taxRate: text(f, 'taxRate'), reorderLevel: text(f, 'reorderLevel'),
    }, id);
  });
  if (state.ok && !id) redirect(`/app/items/${saved}`);
  return state;
}
export async function setItemDisabled(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await stock.setItemDisabled(c, text(f, 'id'), text(f, 'disabled') === 'true'); });
}
export async function deleteItem(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await stock.deleteItem(c, text(f, 'id')); });
  if (state.ok) redirect('/app/items');
  return state;
}

/** Searches change nothing, so unlike `run` they do not refresh the page. */
async function search<T>(fn: () => Promise<{ items: T[]; exact?: string }>): Promise<{ items: T[]; exact?: string; error?: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { items: [], error: e.code };
    if (e instanceof ZodError) return { items: [] };
    throw e;
  }
}
export async function findItems(q: string) {
  const c = await requireCaller();
  return search(() => stock.searchItems(c, q));
}
export async function findCustomers(q: string) {
  const c = await requireCaller();
  return search(async () => ({ items: await selling.searchCustomers(c, q) }));
}
export async function currentItems(ids: string[]) {
  const c = await requireCaller();
  return (await search(async () => ({ items: await stock.currentItems(c, ids) }))).items;
}
export async function posCatalog() {
  const c = await requireCaller();
  return (await search(async () => ({ items: await stock.posCatalog(c) }))).items;
}
export async function purchaseCatalog() {
  const c = await requireCaller();
  return (await search(async () => ({ items: await stock.purchaseCatalog(c) }))).items;
}
export async function customerCatalog() {
  const c = await requireCaller();
  return (await search(async () => ({ items: await selling.customerCatalog(c) }))).items;
}
export async function supplierCatalog() {
  const c = await requireCaller();
  return (await search(async () => ({ items: await buying.supplierCatalog(c) }))).items;
}
export async function saveInvoice(input: selling.InvoiceInput, submit: boolean) {
  const c = await requireCaller();
  return run(async () => {
    const id = await selling.saveInvoice(c, input, submit === true);
    if (submit === true && await selling.isAwaitingApproval(c, id)) return { message: 'pendingApproval' };
  });
}
export async function cancelInvoice(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await selling.cancelInvoice(c, text(f, 'id')); });
}
export async function deleteDraft(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await selling.deleteDraft(c, text(f, 'id')); });
  if (state.ok) redirect('/app/billing');
  return state;
}
export async function uploadRecords(type: UploadType, csv: string, rules: p.UploadRules, write: boolean) {
  const c = await requireCaller();
  return run(async () => {
    if (!Object.hasOwn(UPLOADS, type) || typeof csv !== 'string') throw new AppError('invalid');
    return { upload: await p.upload(c, UPLOADS[type] as p.UploadTarget<unknown>, csv, rules, write === true) };
  });
}
export async function deleteRole(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await p.deleteRole(c, text(f, 'id')); });
  if (state.ok) redirect('/app/roles');
  return state;
}
export async function inviteUser(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    const email = text(f, 'email').trim().toLowerCase();
    const token = await p.invite(c, { email, roleId: text(f, 'roleId'), branchIds: list(f, 'branchIds') });
    const link = `${process.env.BETTER_AUTH_URL}/invite/${token}`;
    await sendMail(email, 'You have been invited', link);
    return { link };
  });
}
export async function revokeInvitation(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.revokeInvitation(c, text(f, 'id')); });
}
export async function updateMember(_: State, f: FormData) {
  const c = await requireCaller();
  const status = text(f, 'status') as 'active' | 'blocked' | 'removed' | '';
  const state = await run(() => p.updateMember(c, text(f, 'id'),
    status ? { status } : { roleId: text(f, 'roleId'), branchIds: list(f, 'branchIds') }));
  if (state.ok && status === 'removed') redirect('/app/team');
  return state;
}
export async function acceptInvitation(_: State, f: FormData) {
  const user = await requireUser();
  const state = await run(async () => selectBusiness(await p.acceptInvitation(user.id, text(f, 'token'))));
  if (state.ok) redirect('/app');
  return state;
}
export async function retryEmail(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await email.retryEmail(c, text(f, 'id')); });
}
export async function cancelEmail(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await email.cancelEmail(c, text(f, 'id')); });
}

export async function uploadFile(_: State, f: FormData) {
  const c = await requireCaller();
  const refType = text(f, 'refType') as filesMod.RefType;
  const refId = text(f, 'refId');
  const file = f.get('file');
  const isPrivate = !!f.get('isPrivate');
  return run(async () => {
    if (!(file instanceof File)) throw new AppError('invalid', 'no file');
    if (file.size === 0) throw new AppError('invalid', 'empty file');
    if (file.size > filesMod.MAX_FILE_BYTES) throw new AppError('uploadSize');
    const buf = Buffer.from(await file.arrayBuffer());
    await filesMod.uploadFile(c, {
      refType, refId, filename: file.name || 'file',
      mimeType: file.type || 'application/octet-stream', content: buf, isPrivate,
    });
  });
}
export async function deleteFile(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await filesMod.deleteFile(c, text(f, 'id')); });
}
export async function addComment(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    await p.addComment(c, { refType: text(f, 'refType'), refId: text(f, 'refId'), body: text(f, 'body') });
  });
}
export async function deleteComment(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.deleteComment(c, text(f, 'id')); });
}
export async function assignRecord(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    await p.assign(c, {
      refType: text(f, 'refType'), refId: text(f, 'refId'),
      assignee: text(f, 'assignee'), description: text(f, 'description') || null,
    });
  });
}
export async function completeAssignment(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.completeAssignment(c, text(f, 'id')); });
}
export async function deleteAssignment(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await p.deleteAssignment(c, text(f, 'id')); });
}
export async function markNotificationsRead(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    const raw = text(f, 'ids');
    if (raw === 'all') await p.markAllRead(c.userId, c.businessId);
    else await p.markRead(c.userId, c.businessId, raw.split(',').filter(Boolean));
  });
}
export async function sendDocEmail(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => {
    await email.sendDocEmail(c, {
      refType: text(f, 'refType'), refId: text(f, 'refId'),
      to: text(f, 'to'), subject: text(f, 'subject'), body: text(f, 'body'),
      link: text(f, 'link') || undefined,
    });
  });
}

export async function switchBusiness(f: FormData) {
  const user = await requireUser();
  const id = text(f, 'id');
  if ((await p.listMyBusinesses(user.id)).some((b) => b.id === id)) await selectBusiness(id);
  redirect('/app');
}
export async function endOtherSessions(_: State) {
  await requireUser();
  await auth().api.revokeOtherSessions({ headers: await headers() });
  return { ok: true, message: 'sessionsEnded' };
}
export async function signOut() {
  await auth().api.signOut({ headers: await headers() });
  redirect('/login');
}

export async function saveLead(_: State, f: FormData) {
  const c = await requireCaller();
  const id = text(f, 'id') || undefined;
  let made = '';
  const state = await run(async () => {
    made = await crm.saveLead(c, {
      name: text(f, 'name'), company: text(f, 'company'), phone: text(f, 'phone'), email: text(f, 'email'), address: text(f, 'address'), notes: text(f, 'notes'),
      source: (text(f, 'source') || undefined) as crm.LeadInput['source'], status: (text(f, 'status') === 'converted' ? undefined : text(f, 'status') || undefined) as crm.LeadInput['status'],
    }, id);
  });
  if (state.ok && !id) redirect(`/app/leads/${made}`);
  return state;
}
export async function deleteLead(_: State, f: FormData) {
  const c = await requireCaller();
  const state = await run(async () => { await crm.deleteLead(c, text(f, 'id')); });
  if (state.ok) redirect('/app/leads');
  return state;
}
export async function saveSalesDoc(input: crm.DocInput, submit: boolean) {
  const c = await requireCaller();
  return run(async () => {
    const id = await crm.saveDoc(c, input, submit === true);
    if (submit === true && await crm.isDocAwaiting(c, input.kind, id)) return { message: 'pendingApproval' };
  });
}
export async function cancelSalesDoc(_: State, f: FormData) {
  const c = await requireCaller();
  return run(async () => { await crm.cancelDoc(c, text(f, 'kind') as crm.DocKind, text(f, 'id')); });
}
export async function deleteSalesDoc(_: State, f: FormData) {
  const c = await requireCaller();
  const kind = text(f, 'kind') as crm.DocKind;
  const state = await run(async () => { await crm.deleteDocDraft(c, kind, text(f, 'id')); });
  if (state.ok) redirect(crm.DOC[kind].path);
  return state;
}

/** The "Create" button on a lead, quotation or sales order. Makes what was asked for and opens it. */
export async function createFrom(f: FormData) {
  const c = await requireCaller();
  const from = text(f, 'from'), id = text(f, 'id'), to = text(f, 'to');
  let next = '';
  const state = await run(async () => {
    if (from === 'lead') {
      if (to === 'quotation') next = `/app/quotations/new?lead=${encodeURIComponent(id)}`;
      else {
        const customerId = await crm.convertLead(c, id);
        next = to === 'customer' ? `/app/customers/${customerId}` : to === 'order' ? `/app/sales-orders/new?lead=${encodeURIComponent(id)}` : `/app/billing/new?customer=${customerId}`;
      }
    } else if (from === 'quotation' && to === 'order') next = `/app/sales-orders/${await crm.orderFromQuotation(c, id)}`;
    else if ((from === 'quotation' || from === 'order') && to === 'invoice') next = `/app/billing/${await crm.invoiceFromDoc(c, from, id)}`;
  });
  if (next && state.ok) redirect(next);
}
