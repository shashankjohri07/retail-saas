import { dayIn } from '@/lib/day';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { accounts, businesses, journalEntries, journalEntryCounters, journalLines, stockMoves } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from '@/modules/platform';

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** System account codes referenced by auto-posting. Keep stable. */
export const SYSTEM = {
  CASH: '1110',
  BANK: '1120',
  DEBTORS: '1210',
  INPUT_TAX: '1310',
  CREDITORS: '2110',
  OUTPUT_TAX: '2210',
  SALES: '4010',
  SALES_RETURNS: '4020',
  PURCHASES: '5010',
  OPENING_EQUITY: '3010',
} as const;

type Seed = { code: string; name: string; type: AccountType; isGroup?: boolean; parent?: string };

const DEFAULT_COA: Seed[] = [
  // Groups (level 1)
  { code: '1000', name: 'Assets', type: 'asset', isGroup: true },
  { code: '2000', name: 'Liabilities', type: 'liability', isGroup: true },
  { code: '3000', name: 'Equity', type: 'equity', isGroup: true },
  { code: '4000', name: 'Income', type: 'income', isGroup: true },
  { code: '5000', name: 'Expenses', type: 'expense', isGroup: true },
  // Groups (level 2)
  { code: '1100', name: 'Current Assets', type: 'asset', isGroup: true, parent: '1000' },
  { code: '1200', name: 'Receivables', type: 'asset', isGroup: true, parent: '1000' },
  { code: '1300', name: 'Tax Receivable', type: 'asset', isGroup: true, parent: '1000' },
  { code: '2100', name: 'Payables', type: 'liability', isGroup: true, parent: '2000' },
  { code: '2200', name: 'Tax Payable', type: 'liability', isGroup: true, parent: '2000' },
  // Leaves (postable)
  { code: SYSTEM.CASH, name: 'Cash in hand', type: 'asset', parent: '1100' },
  { code: SYSTEM.BANK, name: 'Bank', type: 'asset', parent: '1100' },
  { code: SYSTEM.DEBTORS, name: 'Trade debtors', type: 'asset', parent: '1200' },
  { code: SYSTEM.INPUT_TAX, name: 'GST input tax', type: 'asset', parent: '1300' },
  { code: SYSTEM.CREDITORS, name: 'Trade creditors', type: 'liability', parent: '2100' },
  { code: SYSTEM.OUTPUT_TAX, name: 'GST output tax', type: 'liability', parent: '2200' },
  { code: SYSTEM.OPENING_EQUITY, name: 'Opening balance equity', type: 'equity', parent: '3000' },
  { code: SYSTEM.SALES, name: 'Sales', type: 'income', parent: '4000' },
  { code: SYSTEM.SALES_RETURNS, name: 'Sales returns', type: 'income', parent: '4000' },
  { code: SYSTEM.PURCHASES, name: 'Purchases', type: 'expense', parent: '5000' },
  { code: '5100', name: 'Rent', type: 'expense', parent: '5000' },
  { code: '5110', name: 'Salaries', type: 'expense', parent: '5000' },
  { code: '5120', name: 'Electricity', type: 'expense', parent: '5000' },
  { code: '5130', name: 'Transport', type: 'expense', parent: '5000' },
  { code: '5140', name: 'Repairs', type: 'expense', parent: '5000' },
  { code: '5190', name: 'Other expenses', type: 'expense', parent: '5000' },
];

/** Ensure the standard Chart of Accounts exists for this business. Idempotent. */
export async function ensureChart(actor: Actor) {
  const { tx, businessId } = actor;
  const existing = await tx.select({ code: accounts.code, id: accounts.id }).from(accounts).where(eq(accounts.businessId, businessId));
  const byCode = new Map(existing.map((r) => [r.code, r.id]));
  // Checked by code: shops add their own accounts, and later releases add default ones.
  if (DEFAULT_COA.every((s) => byCode.has(s.code))) return;
  // Insert in two passes: groups first, then leaves pointing at them.
  for (const seed of DEFAULT_COA) {
    if (byCode.has(seed.code)) continue;
    const id = newId();
    const parentId = seed.parent ? byCode.get(seed.parent) ?? null : null;
    await tx.insert(accounts).values({ id, businessId, code: seed.code, name: seed.name, type: seed.type, parentId, isGroup: seed.isGroup ?? false, isSystem: true }).onConflictDoNothing();
    byCode.set(seed.code, id);
  }
}

export const listAccounts = (caller: Caller) =>
  act(caller, 'account.read', async (actor) => {
    await ensureChart(actor);
    return actor.tx.select().from(accounts).orderBy(asc(accounts.code));
  });

export const getAccount = (caller: Caller, id: string) =>
  act(caller, 'account.read', async ({ tx }) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await tx.select().from(accounts).where(eq(accounts.id, id));
    return row ?? null;
  });

/** Running balance for one account in a date range. Signed by account type. */
export const accountLedger = (caller: Caller, accountId: string, from: string, to: string) =>
  act(caller, 'account.read', async ({ tx }) => {
    if (!z.uuid().safeParse(accountId).success) return [];
    return tx.select({
      id: journalEntries.id, number: journalEntries.number, postingDate: journalEntries.postingDate,
      narration: journalEntries.narration, refType: journalEntries.refType, refId: journalEntries.refId,
      debit: journalLines.debit, credit: journalLines.credit, lineNarration: journalLines.narration,
    }).from(journalLines)
      .innerJoin(journalEntries, eq(journalEntries.id, journalLines.journalEntryId))
      .where(and(
        eq(journalLines.accountId, accountId),
        eq(journalEntries.status, 'submitted'),
        sql`${journalEntries.postingDate} >= ${from}`,
        sql`${journalEntries.postingDate} <= ${to}`,
      )).orderBy(asc(journalEntries.postingDate), asc(journalEntries.number));
  });

/** Trial Balance: debit and credit totals per account, within a date range. */
export const trialBalance = (caller: Caller, from: string, to: string) =>
  act(caller, 'account.read', async ({ tx }) =>
    tx.select({
      accountId: accounts.id, code: accounts.code, name: accounts.name, type: accounts.type, isGroup: accounts.isGroup,
      debit: sql<number>`coalesce(sum(${journalLines.debit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
      credit: sql<number>`coalesce(sum(${journalLines.credit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
    }).from(accounts)
      .leftJoin(journalLines, eq(journalLines.accountId, accounts.id))
      .leftJoin(journalEntries, and(eq(journalEntries.id, journalLines.journalEntryId), eq(journalEntries.status, 'submitted'),
        sql`${journalEntries.postingDate} >= ${from}`, sql`${journalEntries.postingDate} <= ${to}`))
      .groupBy(accounts.id).orderBy(asc(accounts.code)));

/**
 * What the stock on the shelf was worth at cost, and how much of it was entered as opening stock.
 * Purchases are posted as an expense when received, so unsold goods have to be taken back out.
 */
async function stockValue({ tx, businessId }: Actor, day: string, before = false) {
  const on = sql`(${stockMoves.createdAt} at time zone (select ${businesses.timezone} from ${businesses} where ${businesses.id} = ${businessId}))::date`;
  const [r] = await tx.select({
    value: sql<string>`coalesce(sum(${stockMoves.qty} * ${stockMoves.costPerUnit}), 0)::bigint`,
    opening: sql<string>`coalesce(sum(${stockMoves.qty} * ${stockMoves.costPerUnit}) filter (where ${stockMoves.reason} = 'opening'), 0)::bigint`,
  }).from(stockMoves).where(before ? sql`${on} < ${day}` : sql`${on} <= ${day}`);
  return { value: Number(r!.value), opening: Number(r!.opening) };
}

/** P&L: Income - Expense within a date range. */
export const profitAndLoss = (caller: Caller, from: string, to: string) =>
  act(caller, 'account.read', async (actor) => {
    const { tx } = actor;
    const rows = await tx.select({
      type: accounts.type, code: accounts.code, name: accounts.name, isGroup: accounts.isGroup,
      debit: sql<number>`coalesce(sum(${journalLines.debit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
      credit: sql<number>`coalesce(sum(${journalLines.credit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
    }).from(accounts)
      .leftJoin(journalLines, eq(journalLines.accountId, accounts.id))
      .leftJoin(journalEntries, and(eq(journalEntries.id, journalLines.journalEntryId), eq(journalEntries.status, 'submitted'),
        sql`${journalEntries.postingDate} >= ${from}`, sql`${journalEntries.postingDate} <= ${to}`))
      .where(inArray(accounts.type, ['income', 'expense']))
      .groupBy(accounts.id).orderBy(asc(accounts.code));
    // Income accounts: balance = credit - debit. Expense accounts: balance = debit - credit.
    const income = rows.filter((r) => r.type === 'income' && !r.isGroup).map((r) => ({ ...r, balance: Number(r.credit) - Number(r.debit) }));
    const expense = rows.filter((r) => r.type === 'expense' && !r.isGroup).map((r) => ({ ...r, balance: Number(r.debit) - Number(r.credit) }));
    const [start, end] = [await stockValue(actor, from, true), await stockValue(actor, to)];
    // Opening stock entered during the period was not bought in it, so it is not a gain.
    const unsold = end.value - start.value - (end.opening - start.opening);
    if (unsold !== 0) expense.push({ type: 'expense', code: '', name: unsold > 0 ? 'Less: unsold stock added' : 'Stock used from earlier', isGroup: false, debit: 0, credit: 0, balance: -unsold });
    const totalIncome = income.reduce((s, r) => s + r.balance, 0);
    const totalExpense = expense.reduce((s, r) => s + r.balance, 0);
    return { income, expense, totalIncome, totalExpense, netProfit: totalIncome - totalExpense };
  });

/** Balance Sheet: Assets vs Liabilities + Equity as of a date. */
export const balanceSheet = (caller: Caller, asOf: string) =>
  act(caller, 'account.read', async (actor) => {
    const { tx } = actor;
    const rows = await tx.select({
      type: accounts.type, code: accounts.code, name: accounts.name, isGroup: accounts.isGroup,
      debit: sql<number>`coalesce(sum(${journalLines.debit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
      credit: sql<number>`coalesce(sum(${journalLines.credit}) filter (where ${journalEntries.id} is not null), 0)::bigint`,
    }).from(accounts)
      .leftJoin(journalLines, eq(journalLines.accountId, accounts.id))
      .leftJoin(journalEntries, and(eq(journalEntries.id, journalLines.journalEntryId), eq(journalEntries.status, 'submitted'),
        sql`${journalEntries.postingDate} <= ${asOf}`))
      .where(inArray(accounts.type, ['asset', 'liability', 'equity', 'income', 'expense']))
      .groupBy(accounts.id).orderBy(asc(accounts.code));
    const asset = rows.filter((r) => r.type === 'asset' && !r.isGroup).map((r) => ({ ...r, balance: Number(r.debit) - Number(r.credit) }));
    const liability = rows.filter((r) => r.type === 'liability' && !r.isGroup).map((r) => ({ ...r, balance: Number(r.credit) - Number(r.debit) }));
    const equity = rows.filter((r) => r.type === 'equity' && !r.isGroup).map((r) => ({ ...r, balance: Number(r.credit) - Number(r.debit) }));
    const stock = await stockValue(actor, asOf);
    if (stock.value !== 0) asset.push({ type: 'asset', code: '', name: 'Stock in hand', isGroup: false, debit: 0, credit: 0, balance: stock.value });
    if (stock.opening !== 0) equity.push({ type: 'equity', code: '', name: 'Opening stock', isGroup: false, debit: 0, credit: 0, balance: stock.opening });
    // Income and expense are never closed into equity, so carry the result to date there.
    const profit = rows.filter((r) => r.type === 'income' || r.type === 'expense').reduce((s, r) => s + Number(r.credit) - Number(r.debit), 0) + stock.value - stock.opening;
    if (profit !== 0) equity.push({ type: 'equity', code: '', name: 'Profit or loss to date', isGroup: false, debit: 0, credit: 0, balance: profit });
    const totalAsset = asset.reduce((s, r) => s + r.balance, 0);
    const totalLiability = liability.reduce((s, r) => s + r.balance, 0);
    const totalEquity = equity.reduce((s, r) => s + r.balance, 0);
    return { asset, liability, equity, totalAsset, totalLiability, totalEquity, difference: totalAsset - totalLiability - totalEquity };
  });

/** Today where the business is: the date its journal entries and receipts carry. */
export async function businessDay({ tx, businessId }: Actor) {
  const [b] = await tx.select({ timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId));
  return dayIn(b!.timezone);
}

/** Internal: post a double-entry journal. Called from invoice/payment/receipt/return submit paths. */
export async function postJournal(actor: Actor, params: {
  postingDate: string;
  narration: string;
  refType: 'invoice' | 'payment' | 'receipt' | 'return' | 'expense';
  refId: string;
  lines: { accountCode: string; debit?: number; credit?: number; partyType?: 'customer' | 'supplier'; partyId?: string; narration?: string }[];
}) {
  const { tx, businessId, userId } = actor;
  await ensureChart(actor);

  // Resolve account codes to ids.
  const codes = [...new Set(params.lines.map((l) => l.accountCode))];
  const accountRows = await tx.select({ id: accounts.id, code: accounts.code }).from(accounts).where(and(eq(accounts.businessId, businessId), inArray(accounts.code, codes)));
  const byCode = new Map(accountRows.map((r) => [r.code, r.id]));
  for (const c of codes) if (!byCode.has(c)) throw new AppError('invalid');

  const totalDebit = params.lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const totalCredit = params.lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (totalDebit !== totalCredit) throw new AppError('invalid');
  if (!totalDebit) return; // nothing to post

  const [counter] = await tx.insert(journalEntryCounters).values({ businessId, last: 1 })
    .onConflictDoUpdate({ target: journalEntryCounters.businessId, set: { last: sql`${journalEntryCounters.last} + 1` } }).returning();
  const number = `JV-${String(counter!.last).padStart(5, '0')}`;
  const id = newId();
  await tx.insert(journalEntries).values({
    id, businessId, number, status: 'submitted', postingDate: params.postingDate,
    narration: params.narration, refType: params.refType, refId: params.refId,
    totalDebit, totalCredit, createdBy: userId,
  });
  await tx.insert(journalLines).values(params.lines.map((l) => ({
    id: newId(), businessId, journalEntryId: id,
    accountId: byCode.get(l.accountCode)!,
    debit: l.debit ?? 0, credit: l.credit ?? 0,
    partyType: l.partyType, partyId: l.partyId, narration: l.narration,
  })));
}

/** Reverse a previously-posted journal when the source document is cancelled. */
export async function cancelJournal(actor: Actor, refType: string, refId: string) {
  const { tx, businessId } = actor;
  await tx.update(journalEntries).set({ status: 'cancelled', cancelledAt: new Date() })
    .where(and(eq(journalEntries.businessId, businessId), eq(journalEntries.refType, refType), eq(journalEntries.refId, refId), eq(journalEntries.status, 'submitted')));
}
