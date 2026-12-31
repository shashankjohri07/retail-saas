import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@/db/client';
import { businesses, items } from '@/db/schema';
import { AppError, isForeignKeyViolation, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { decimals, parseDecimal, showDecimal, showPercent } from '@/lib/money';
import { act, type Caller, type UploadTarget } from '@/modules/platform';

const decimal = (places: number, max = Infinity) => z.string().transform((v, ctx) => {
  const n = parseDecimal(v, places);
  if (n === undefined || n > max) { ctx.addIssue({ code: 'custom', message: 'number' }); return z.NEVER; }
  return n;
});

const flag = z.union([z.boolean(), z.enum(['on', 'off', 'true', 'false', '1', '0', ''])])
  .transform((v) => v === true || v === 'on' || v === 'true' || v === '1');
const optDecimal = (places: number) => z.string().optional().transform((v) => (v ?? '').trim()).transform((v, ctx) => {
  if (!v) return null;
  const n = parseDecimal(v, places);
  if (n === undefined || n < 0) { ctx.addIssue({ code: 'custom', message: 'number' }); return z.NEVER; }
  return n;
});

/** Price and tax arrive as typed text and are stored exactly. */
export const itemInput = (currency: string) => z.object({
  name: z.string().trim().min(1).max(150),
  sku: z.string().trim().min(1).max(60),
  barcode: z.string().trim().max(60).transform((v) => v || null),
  brandId: z.uuid().nullable().or(z.literal('').transform(() => null)).optional().default(null),
  categoryId: z.uuid().nullable().or(z.literal('').transform(() => null)).optional().default(null),
  unit: z.string().trim().max(20).transform((v) => v || 'Nos'),
  description: z.string().trim().max(2000).transform((v) => v || null).optional().default(null),
  hsnCode: z.string().trim().max(8).transform((v) => v || null).optional().default(null),
  isStockItem: flag.optional().default(true),
  allowNegativeStock: flag.optional().default(false),
  isSalesItem: flag.optional().default(true),
  isPurchaseItem: flag.optional().default(false),
  price: decimal(decimals(currency)),
  purchaseRate: z.string().optional().transform((v) => (v ?? '').trim() || '0').pipe(decimal(decimals(currency))),
  taxRate: z.string().transform((v) => v.trim() || '0').pipe(decimal(2, 10_000)),
  reorderLevel: optDecimal(3).transform((v) => (v === null ? null : v / 1000)),
});
export type ItemInput = z.input<ReturnType<typeof itemInput>>;

const currencyOf = async (tx: Tx, businessId: string) =>
  (await tx.select({ currency: businesses.currency }).from(businesses).where(eq(businesses.id, businessId)))[0]!.currency;

const explain = (e: unknown) => (isUniqueViolation(e) ? new AppError('itemDuplicate') : isForeignKeyViolation(e) ? new AppError('inUse') : e);

export const listItems = (caller: Caller) => act(caller, 'item.read', ({ tx }) => tx.select().from(items).orderBy(items.name));

export const getItem = (caller: Caller, id: string) =>
  act(caller, 'item.read', async ({ tx }) =>
    (z.uuid().safeParse(id).success ? (await tx.select().from(items).where(eq(items.id, id)))[0] : undefined) ?? null);

export const saveItem = async (caller: Caller, input: ItemInput, id?: string) => {
  try {
    return await act(caller, id ? 'item.write' : 'item.create', async ({ tx, audit }) => {
      const data = itemInput(await currencyOf(tx, caller.businessId)).parse(input);
      if (!id) {
        const created = newId();
        await tx.insert(items).values({ id: created, businessId: caller.businessId, ...data });
        await audit('item.create', 'item', created, undefined, data);
        return created;
      }
      const [before] = await tx.select().from(items).where(eq(items.id, id)).for('update');
      if (!before) throw new AppError('notFound');
      await tx.update(items).set(data).where(eq(items.id, id));
      await audit('item.update', 'item', id, before, data);
      return id;
    });
  } catch (e) {
    throw explain(e);
  }
};

export const setItemDisabled = (caller: Caller, id: string, disabled: boolean) =>
  act(caller, 'item.write', async ({ tx, audit }) => {
    const rows = await tx.update(items).set({ disabled }).where(eq(items.id, id)).returning({ id: items.id });
    if (!rows.length) throw new AppError('notFound');
    await audit(disabled ? 'item.disable' : 'item.enable', 'item', id);
  });

export const deleteItem = async (caller: Caller, id: string) => {
  try {
    await act(caller, 'item.delete', async ({ tx, audit }) => {
      const [before] = await tx.delete(items).where(eq(items.id, id)).returning();
      if (!before) throw new AppError('notFound');
      await audit('item.delete', 'item', id, before);
    });
  } catch (e) {
    throw explain(e);
  }
};

const sellable = { id: items.id, name: items.name, sku: items.sku, unit: items.unit, price: items.price, taxRate: items.taxRate };
export type SellableItem = { id: string; name: string; sku: string; unit: string; price: number; taxRate: number };

export type ItemContext = 'sales' | 'purchase';
const contextFilter = (context?: ItemContext) =>
  context === 'purchase' ? eq(items.isPurchaseItem, true)
  : context === 'sales' ? eq(items.isSalesItem, true)
  : eq(items.isSalesItem, true);

/** Suggestions while typing. `exact` is the item whose barcode or SKU is the whole text, as a scanner sends it. */
export const searchItems = (caller: Caller, text: string, context?: ItemContext) =>
  act(caller, 'item.read', async ({ tx }): Promise<{ items: SellableItem[]; exact?: string }> => {
    const q = z.string().trim().max(150).parse(text);
    const ctx = contextFilter(context);
    if (!q) {
      const rows = await tx.select(sellable).from(items)
        .where(and(eq(items.disabled, false), ctx)).orderBy(asc(items.name)).limit(8);
      return { items: rows, exact: undefined };
    }
    const like = q.replace(/[\\%_]/g, '\\$&');
    const isCode = or(eq(items.barcode, q), sql`lower(${items.sku}) = lower(${q})`)!;
    const rows = await tx.select({ ...sellable, isCode: sql<boolean>`coalesce(${isCode}, false)` }).from(items)
      .where(and(eq(items.disabled, false), ctx, or(isCode, ilike(items.sku, `${like}%`), ilike(items.name, `%${like}%`))))
      // A barcode wins over another item's identical SKU.
      .orderBy(desc(sql`coalesce(${items.barcode} = ${q}, false)`), desc(sql`coalesce(${isCode}, false)`), asc(items.name)).limit(8);
    return { items: rows.map(({ isCode: _, ...item }): SellableItem => item), exact: rows[0]?.isCode ? rows[0].id : undefined };
  });

/** Full sellable catalog for POS: id/name/sku/barcode/unit/price/taxRate.
 *  Capped at 5000 rows — POS is for retail counters, not warehouse-scale catalogs. */
export const posCatalog = (caller: Caller, context?: ItemContext) =>
  act(caller, 'item.read', ({ tx }) =>
    tx.select({ ...sellable, barcode: items.barcode }).from(items)
      .where(and(eq(items.disabled, false), contextFilter(context)))
      .orderBy(asc(items.name)).limit(5000));

/** Create an item inline from a picker — just a name, with sensible defaults. The context picks which flag is on. */
export const quickCreateItem = (caller: Caller, input: { name: string; context: ItemContext }) =>
  act(caller, 'item.create', async ({ tx, audit }) => {
    const name = z.string().trim().min(1).max(150).parse(input.name);
    const sku = newId().slice(0, 8).toUpperCase();
    const id = newId();
    const values = {
      id, businessId: caller.businessId, name, sku,
      unit: 'Nos', isStockItem: true,
      isSalesItem: input.context === 'sales',
      isPurchaseItem: input.context === 'purchase',
      price: 0, purchaseRate: 0, taxRate: 0,
    };
    try {
      await tx.insert(items).values(values);
      await audit('item.create', 'item', id, undefined, values);
      return { id, name, sku, unit: 'Nos', price: 0, taxRate: 0, barcode: null as string | null };
    } catch (e) { throw explain(e); }
  });

/** Purchase-side catalog for client-side pickers (uses purchase_rate as price). */
export const purchaseCatalog = (caller: Caller) =>
  act(caller, 'item.read', ({ tx }) =>
    tx.select({ id: items.id, name: items.name, sku: items.sku, unit: items.unit, price: items.purchaseRate, taxRate: items.taxRate, barcode: items.barcode })
      .from(items).where(and(eq(items.disabled, false), eq(items.isPurchaseItem, true)))
      .orderBy(asc(items.name)).limit(5000));

export const currentItems = (caller: Caller, ids: string[]) =>
  act(caller, 'item.read', ({ tx }): Promise<SellableItem[]> =>
    tx.select(sellable).from(items).where(and(eq(items.disabled, false), eq(items.isSalesItem, true), inArray(items.id, z.array(z.uuid()).min(1).max(200).parse(ids)))));

/** Same as searchItems but for purchasing: filters to is_purchase_item, and the price we return is the buying rate. */
export const searchPurchaseItems = (caller: Caller, text: string) =>
  act(caller, 'item.read', async ({ tx }): Promise<{ items: SellableItem[]; exact?: string }> => {
    const q = z.string().trim().max(150).parse(text);
    if (!q) {
      const rows = await tx.select({ id: items.id, name: items.name, sku: items.sku, unit: items.unit, price: items.purchaseRate, taxRate: items.taxRate })
        .from(items).where(and(eq(items.disabled, false), eq(items.isPurchaseItem, true))).orderBy(asc(items.name)).limit(8);
      return { items: rows, exact: undefined };
    }
    const like = q.replace(/[\\%_]/g, '\\$&');
    const isCode = or(eq(items.barcode, q), sql`lower(${items.sku}) = lower(${q})`)!;
    const rows = await tx.select({
      id: items.id, name: items.name, sku: items.sku, unit: items.unit,
      price: items.purchaseRate, taxRate: items.taxRate,
      isCode: sql<boolean>`coalesce(${isCode}, false)`,
    }).from(items)
      .where(and(eq(items.disabled, false), eq(items.isPurchaseItem, true), or(isCode, ilike(items.sku, `${like}%`), ilike(items.name, `%${like}%`))))
      .orderBy(desc(sql`coalesce(${items.barcode} = ${q}, false)`), desc(sql`coalesce(${isCode}, false)`), asc(items.name)).limit(8);
    return { items: rows.map(({ isCode: _, ...item }): SellableItem => item), exact: rows[0]?.isCode ? rows[0].id : undefined };
  });

export const itemUpload: UploadTarget<z.output<ReturnType<typeof itemInput>>> = {
  type: 'item',
  columns: ['sku', 'name', 'barcode', 'unit', 'price', 'purchaseRate', 'taxRate', 'hsnCode', 'description', 'isStockItem', 'allowNegativeStock', 'isSalesItem', 'isPurchaseItem', 'reorderLevel'],
  async prepare({ tx, businessId }) {
    const currency = await currencyOf(tx, businessId);
    const places = decimals(currency);
    const rows = await tx.select().from(items);
    const barcodes = new Map(rows.flatMap((r) => (r.barcode ? [[r.barcode, r.id] as const] : [])));
    const bool = (b: boolean) => (b ? 'true' : 'false');
    return {
      schema: itemInput(currency),
      keyOf: (raw) => raw.sku?.trim() || undefined,
      existing: new Map(rows.map((r) => [r.sku, {
        id: r.id,
        raw: {
          sku: r.sku, name: r.name, barcode: r.barcode ?? '', unit: r.unit,
          price: showDecimal(r.price, places), purchaseRate: showDecimal(r.purchaseRate, places),
          taxRate: showPercent(r.taxRate), hsnCode: r.hsnCode ?? '', description: r.description ?? '',
          isStockItem: bool(r.isStockItem), allowNegativeStock: bool(r.allowNegativeStock),
          isSalesItem: bool(r.isSalesItem), isPurchaseItem: bool(r.isPurchaseItem),
          reorderLevel: r.reorderLevel == null ? '' : String(r.reorderLevel),
        },
      }])),
      // Within the file as well as against saved items.
      clash: (data, id) => {
        if (!data.barcode) return undefined;
        const holder = barcodes.get(data.barcode);
        if (holder !== undefined && holder !== id) return 'barcode';
        barcodes.set(data.barcode, id);
        return undefined;
      },
    };
  },
  insert: async ({ tx, businessId }, rows) => { await tx.insert(items).values(rows.map(({ id, data }) => ({ id, businessId, ...data }))); },
  update: async ({ tx }, id, data) => { await tx.update(items).set(data).where(eq(items.id, id)); },
};
