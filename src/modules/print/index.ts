import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { businesses, printFormats } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Actor, type Caller } from '@/modules/platform';
import { INVOICE_A4_HTML, INVOICE_A4_CSS, THERMAL_HTML, THERMAL_CSS } from './defaults';

export const APPLIES_TO = ['invoice', 'receipt', 'return'] as const;
export type AppliesTo = (typeof APPLIES_TO)[number];
export const PAGE_SIZES = ['a4', 'thermal_80', 'thermal_58'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export const printFormatInput = z.object({
  name: z.string().trim().min(1).max(80),
  appliesTo: z.enum(APPLIES_TO),
  isDefault: z.boolean().optional().default(false),
  bodyHtml: z.string().min(1).max(50_000),
  customCss: z.string().max(20_000).nullish().transform((v) => v || null),
  pageSize: z.enum(PAGE_SIZES).default('a4'),
  marginMm: z.number().int().min(0).max(50).default(15),
});
export type PrintFormatInput = z.input<typeof printFormatInput>;

/** Receipt and credit note layouts are the bill layouts with their own titles; the data keys are the same. */
const titled = (html: string, title: string, party: string, noun: string) => html
  .replace('>Tax Invoice<', `>${title}<`).replace('>Bill To<', `>${party}<`)
  .replace('This is a computer-generated invoice.', `This is a computer-generated ${noun}.`);

const KINDS: Record<AppliesTo, { a4Name: string; prefix: string; html: (h: string) => string }> = {
  invoice: { a4Name: 'Standard Tax Invoice (A4)', prefix: 'Thermal', html: (h) => h },
  receipt: { a4Name: 'Purchase Receipt (A4)', prefix: 'Receipt thermal', html: (h) => titled(h, 'Purchase Receipt', 'Supplier', 'receipt') },
  return: { a4Name: 'Credit Note (A4)', prefix: 'Credit note thermal', html: (h) => titled(h, 'Credit Note', 'Customer', 'credit note') },
};

/** Seed the starter layouts a business does not have yet; the default follows the paper size in Settings. */
export async function ensureFormats(actor: Actor): Promise<void> {
  const { tx, businessId } = actor;
  const existing = await tx.select({ appliesTo: printFormats.appliesTo }).from(printFormats).where(eq(printFormats.isSystem, true));
  const have = new Set(existing.map((r) => r.appliesTo));
  if (have.size === APPLIES_TO.length) return;
  const [business] = await tx.select({ size: businesses.printFormat }).from(businesses).where(eq(businesses.id, businessId));
  const size = business?.size ?? 'a4';
  for (const appliesTo of APPLIES_TO.filter((k) => !have.has(k))) {
    const kind = KINDS[appliesTo];
    const layouts = [
      { name: kind.a4Name, bodyHtml: kind.html(INVOICE_A4_HTML), customCss: INVOICE_A4_CSS, pageSize: 'a4' as const, marginMm: 15 },
      { name: `${kind.prefix} 80mm`, bodyHtml: kind.html(THERMAL_HTML), customCss: THERMAL_CSS, pageSize: 'thermal_80' as const, marginMm: 2 },
      { name: `${kind.prefix} 58mm`, bodyHtml: kind.html(THERMAL_HTML), customCss: THERMAL_CSS, pageSize: 'thermal_58' as const, marginMm: 2 },
    ];
    for (const l of layouts) {
      await tx.insert(printFormats).values({ id: newId(), businessId, appliesTo, isSystem: true, isDefault: l.pageSize === size, ...l })
        .onConflictDoNothing();
    }
  }
}

/** Makes the default layout of every document use this paper size. A default already on that size is kept. */
export const applyPaperSize = (caller: Caller, size: PageSize) =>
  act(caller, 'settings.write', async (actor) => {
    await ensureFormats(actor);
    for (const appliesTo of APPLIES_TO) {
      const rows = await actor.tx.select().from(printFormats).where(eq(printFormats.appliesTo, appliesTo)).orderBy(desc(printFormats.isSystem), asc(printFormats.createdAt));
      if (rows.find((r) => r.isDefault)?.pageSize === size) continue;
      const next = rows.find((r) => r.pageSize === size);
      if (!next) continue;
      await actor.tx.update(printFormats).set({ isDefault: false }).where(and(eq(printFormats.appliesTo, appliesTo), eq(printFormats.isDefault, true)));
      await actor.tx.update(printFormats).set({ isDefault: true }).where(eq(printFormats.id, next.id));
    }
  });

export const listPrintFormats = (caller: Caller) =>
  act(caller, 'print_format.read', async (actor) => {
    await ensureFormats(actor);
    return actor.tx.select().from(printFormats).orderBy(asc(printFormats.appliesTo), asc(printFormats.name));
  });

export const getPrintFormat = (caller: Caller, id: string) =>
  act(caller, 'print_format.read', async ({ tx }) => {
    if (!z.uuid().safeParse(id).success) return null;
    const [row] = await tx.select().from(printFormats).where(eq(printFormats.id, id));
    return row ?? null;
  });

/** For a doctype, return the default format if any, else the first; seeds if empty. */
export const activeFormat = (caller: Caller, appliesTo: AppliesTo, explicitId?: string) =>
  act(caller, appliesTo === 'receipt' ? 'receipt.read' : 'invoice.read', async (actor) => {
    await ensureFormats(actor);
    if (explicitId && z.uuid().safeParse(explicitId).success) {
      const [row] = await actor.tx.select().from(printFormats).where(eq(printFormats.id, explicitId));
      if (row) return row;
    }
    const rows = await actor.tx.select().from(printFormats)
      .where(eq(printFormats.appliesTo, appliesTo))
      .orderBy(asc(printFormats.isDefault), asc(printFormats.createdAt));
    const defaultOne = rows.find((r) => r.isDefault);
    return defaultOne ?? rows[0] ?? null;
  });

export const savePrintFormat = (caller: Caller, input: PrintFormatInput, id?: string) =>
  act(caller, id ? 'print_format.write' : 'print_format.create', async ({ tx, businessId, audit }) => {
    const data = printFormatInput.parse(input);
    // Clear other default of the same doctype if this one is default.
    if (data.isDefault) {
      await tx.update(printFormats).set({ isDefault: false })
        .where(and(eq(printFormats.businessId, businessId), eq(printFormats.appliesTo, data.appliesTo), eq(printFormats.isDefault, true)));
      // Settings shows the paper size of the bill layout.
      if (data.appliesTo === 'invoice') await tx.update(businesses).set({ printFormat: data.pageSize }).where(eq(businesses.id, businessId));
    }
    if (!id) {
      const created = newId();
      await tx.insert(printFormats).values({ id: created, businessId, ...data, isSystem: false });
      await audit('print_format.create', 'print_format', created, undefined, { name: data.name, appliesTo: data.appliesTo });
      return created;
    }
    const [before] = await tx.select().from(printFormats).where(eq(printFormats.id, id));
    if (!before) throw new AppError('notFound');
    if (before.isSystem && (before.bodyHtml !== data.bodyHtml || before.name !== data.name)) {
      // System formats can be marked default / undefault but not renamed or re-templated.
      throw new AppError('forbidden');
    }
    await tx.update(printFormats).set({ ...data, updatedAt: new Date() }).where(eq(printFormats.id, id));
    await audit('print_format.update', 'print_format', id);
    return id;
  });

export const deletePrintFormat = (caller: Caller, id: string) =>
  act(caller, 'print_format.delete', async ({ tx, audit }) => {
    const [row] = await tx.select().from(printFormats).where(eq(printFormats.id, id));
    if (!row) throw new AppError('notFound');
    if (row.isSystem) throw new AppError('forbidden');
    await tx.delete(printFormats).where(eq(printFormats.id, id));
    await audit('print_format.delete', 'print_format', id);
  });

export { INVOICE_A4_HTML, INVOICE_A4_CSS, THERMAL_HTML, THERMAL_CSS } from './defaults';
