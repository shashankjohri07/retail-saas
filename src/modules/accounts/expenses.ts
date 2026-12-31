import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { accounts, branches, businesses, expenseCounters, expenses } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from '@/modules/platform';
import { cancelJournal, ensureChart, postJournal, SYSTEM } from './index';

export const EXPENSE_MODES = ['cash', 'card', 'upi', 'bank', 'cheque'] as const;

export const expenseInput = z.object({
  id: z.uuid(),
  branchId: z.uuid(),
  accountId: z.uuid(),
  amount: z.number().int().positive().max(1e15),
  mode: z.enum(EXPENSE_MODES),
  spentOn: z.iso.date(),
  paidTo: z.string().trim().max(120).transform((v) => v || null),
  reference: z.string().trim().max(60).transform((v) => v || null),
  notes: z.string().trim().max(500).transform((v) => v || null),
});
export type ExpenseInput = z.input<typeof expenseInput>;

const inMyBranches = ({ branchIds }: Actor) => (branchIds.length ? inArray(expenses.branchId, branchIds) : undefined);
/** Every postable expense account except stock purchases, which only purchase receipts post to. */
const isCategory = and(eq(accounts.type, 'expense'), eq(accounts.isGroup, false), sql`${accounts.code} <> ${SYSTEM.PURCHASES}`);

export const expenseCategories = (caller: Caller) =>
  act(caller, 'expense.read', async (actor) => {
    await ensureChart(actor);
    return actor.tx.select({ id: accounts.id, name: accounts.name }).from(accounts).where(isCategory).orderBy(accounts.name);
  });

/** A new category is an expense account, so it shows up in the profit and loss statement by name. */
export const addExpenseCategory = (caller: Caller, input: string) =>
  act(caller, 'expense.create', async (actor) => {
    const name = z.string().trim().min(1).max(60).parse(input);
    const { tx, businessId, audit } = actor;
    await ensureChart(actor);
    // Lock the parent group so two new categories cannot take the same code.
    const [parent] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.code, '5000')).for('update');
    const [same] = await tx.select({ id: accounts.id }).from(accounts).where(and(isCategory, sql`lower(${accounts.name}) = lower(${name})`));
    if (same) throw new AppError('duplicate');
    const [last] = await tx.select({ code: sql<number>`coalesce(max(${accounts.code}::int), 5199)` }).from(accounts)
      .where(sql`${accounts.code} ~ '^5[2-9][0-9]{2}$'`);
    const id = newId();
    await tx.insert(accounts).values({ id, businessId, code: String(Number(last!.code) + 1), name, type: 'expense', parentId: parent!.id });
    await audit('account.create', 'account', id, undefined, { name });
    return { id, name };
  });

const row = {
  id: expenses.id, number: expenses.number, status: expenses.status, category: accounts.name, amount: expenses.amount,
  currency: expenses.currency, mode: expenses.mode, spentOn: expenses.spentOn, paidTo: expenses.paidTo,
  reference: expenses.reference, notes: expenses.notes, branch: branches.name,
};
const select = (actor: Actor) => actor.tx.select(row).from(expenses)
  .innerJoin(accounts, eq(accounts.id, expenses.accountId))
  .innerJoin(branches, eq(branches.id, expenses.branchId));

export const listExpenses = (caller: Caller) =>
  act(caller, 'expense.read', (actor) => select(actor).where(inMyBranches(actor)).orderBy(desc(expenses.spentOn), desc(expenses.createdAt)).limit(500));

export const getExpense = (caller: Caller, id: string) =>
  act(caller, 'expense.read', async (actor) =>
    (z.uuid().safeParse(id).success ? (await select(actor).where(and(eq(expenses.id, id), inMyBranches(actor))))[0] : undefined) ?? null);

export const expenseBranches = (caller: Caller) =>
  act(caller, 'expense.read', ({ tx, branchIds }) =>
    tx.select({ id: branches.id, name: branches.name }).from(branches)
      .where(and(isNull(branches.archivedAt), branchIds.length ? inArray(branches.id, branchIds) : undefined)).orderBy(branches.type, branches.name));

/** Records money spent and posts it at once: Dr the expense category, Cr Cash or Bank. */
export const saveExpense = (caller: Caller, input: ExpenseInput) =>
  act(caller, 'expense.create', async (actor) => {
    const data = expenseInput.parse(input);
    const { tx, businessId, audit } = actor;
    if (actor.branchIds.length && !actor.branchIds.includes(data.branchId)) throw new AppError('forbidden');
    await ensureChart(actor);
    const [category] = await tx.select({ code: accounts.code, name: accounts.name }).from(accounts).where(and(isCategory, eq(accounts.id, data.accountId)));
    if (!category) throw new AppError('invalid');
    const [business] = await tx.select({ currency: businesses.currency }).from(businesses).where(eq(businesses.id, businessId));
    const [counter] = await tx.insert(expenseCounters).values({ businessId, last: 1 })
      .onConflictDoUpdate({ target: expenseCounters.businessId, set: { last: sql`${expenseCounters.last} + 1` } }).returning();
    const number = `EXP-${String(counter!.last).padStart(4, '0')}`;
    const created = await tx.insert(expenses)
      .values({ ...data, businessId, number, currency: business!.currency, createdBy: caller.userId })
      .onConflictDoNothing({ target: expenses.id }).returning({ id: expenses.id });
    if (!created.length) throw new AppError('alreadySubmitted');
    await postJournal(actor, {
      postingDate: data.spentOn,
      narration: `Expense ${number}: ${category.name}`,
      refType: 'expense', refId: data.id,
      lines: [{ accountCode: category.code, debit: data.amount }, { accountCode: data.mode === 'cash' ? SYSTEM.CASH : SYSTEM.BANK, credit: data.amount }],
    });
    await audit('expense.create', 'expense', data.id, undefined, { number, amount: data.amount });
    return data.id;
  });

export const cancelExpense = (caller: Caller, id: string) =>
  act(caller, 'expense.cancel', async (actor) => {
    const rows = await actor.tx.update(expenses).set({ status: 'cancelled', cancelledAt: new Date() })
      .where(and(eq(expenses.id, id), eq(expenses.status, 'submitted'), inMyBranches(actor))).returning({ id: expenses.id });
    if (!rows.length) throw new AppError('notFound');
    await cancelJournal(actor, 'expense', id);
    await actor.audit('expense.cancel', 'expense', id);
  });
