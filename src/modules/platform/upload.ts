import { z } from 'zod';
import { AppError, isUniqueViolation } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, assertCan, type Actor, type Caller } from './context';

export const MAX_UPLOAD_ROWS = 5000;
/** Below the 1 MB limit Next.js puts on a server action. */
export const MAX_UPLOAD_BYTES = 900_000;

type Raw = Record<string, string>;
/** What a module provides so its records can be uploaded with the same checks as typing them in. */
export type UploadTarget<T> = {
  type: 'item' | 'customer' | 'supplier' | 'branch';
  columns: readonly string[];
  prepare: (actor: Actor) => Promise<{
    schema: z.ZodType<T>;
    /** What makes a row the same record as a saved one. No key means always new. */
    keyOf: (raw: Raw) => string | undefined;
    existing: Map<string, { id: string; raw: Raw }>;
    clash?: (data: T, id: string) => string | undefined;
  }>;
  insert: (actor: Actor, rows: { id: string; data: T }[]) => Promise<void>;
  update: (actor: Actor, id: string, data: T) => Promise<void>;
};

export const uploadRules = z.object({ existing: z.enum(['skip', 'update']), errors: z.enum(['stop', 'continue']) });
export type UploadRules = z.infer<typeof uploadRules>;
export type UploadProblem = { row: number; reason: 'value' | 'repeated' | 'taken' | 'cells'; column?: string };
export type UploadResult = { create: number; update: number; skip: number; bad: number; problems: UploadProblem[]; written: boolean };

/** Quoted cells, doubled quotes, line breaks inside quotes, and comma, semicolon or tab separators. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const head = source.slice(0, source.search(/\r|\n|$/));
  const separator = [',', ';', '\t'].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      rows.push([...row, cell]); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

const heading = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Checks every row; with `write` also saves, all in one transaction. Columns missing from the file keep
 * their saved value when a record is updated.
 */
export async function upload<T>(caller: Caller, target: UploadTarget<T>, csv: string, rulesInput: UploadRules, write: boolean): Promise<UploadResult> {
  try {
    return await act(caller, `${target.type}.upload`, async (actor) => {
      assertCan(actor, `${target.type}.create`);
      const rules = uploadRules.parse(rulesInput);
      if (rules.existing === 'update') assertCan(actor, `${target.type}.write`);
      if (csv.length > MAX_UPLOAD_BYTES) throw new AppError('uploadSize');

      const [head = [], ...body] = parseCsv(csv);
      const columns = head.map((h) => target.columns.find((c) => heading(c) === heading(h)));
      if (!columns.length || columns.includes(undefined) || new Set(columns).size !== columns.length) throw new AppError('uploadColumns');
      const rows = body.map((cells, i) => ({ cells, row: i + 2 })).filter((r) => r.cells.some((c) => c.trim()));
      if (!rows.length) throw new AppError('uploadEmpty');
      if (rows.length > MAX_UPLOAD_ROWS) throw new AppError('uploadSize');

      const { schema, keyOf, existing, clash } = await target.prepare(actor);
      const seen = new Set<string>();
      const problems: UploadProblem[] = [];
      const create: { id: string; data: T }[] = [];
      const update: { id: string; data: T; before: Raw }[] = [];
      let skip = 0;
      for (const { cells, row } of rows) {
        if (cells.length > columns.length && cells.slice(columns.length).some((c) => c.trim())) { problems.push({ row, reason: 'cells' }); continue; }
        const given: Raw = Object.fromEntries(columns.map((c, i) => [c!, cells[i] ?? '']));
        const key = keyOf(given);
        if (key && seen.has(key)) { problems.push({ row, reason: 'repeated' }); continue; }
        if (key) seen.add(key);
        const saved = key ? existing.get(key) : undefined;
        if (saved && rules.existing === 'skip') { skip++; continue; }
        const blank = Object.fromEntries(target.columns.map((c) => [c, '']));
        const parsed = schema.safeParse({ ...blank, ...saved?.raw, ...given });
        if (!parsed.success) { problems.push({ row, reason: 'value', column: String(parsed.error.issues[0]!.path[0]) }); continue; }
        const id = saved?.id ?? newId();
        const taken = clash?.(parsed.data, id);
        if (taken) { problems.push({ row, reason: 'taken', column: taken }); continue; }
        if (saved) update.push({ id, data: parsed.data, before: saved.raw });
        else create.push({ id, data: parsed.data });
      }

      const written = write && !(problems.length && rules.errors === 'stop') && create.length + update.length > 0;
      if (written) {
        // Updates first: they may free a barcode that a new row uses.
        for (const u of update) await target.update(actor, u.id, u.data);
        for (let i = 0; i < create.length; i += 500) await target.insert(actor, create.slice(i, i + 500));
        for (const u of update) await actor.audit(`${target.type}.update`, target.type, u.id, undefined, { changed: columns, by: 'upload' });
        await actor.audit(`${target.type}.upload`, target.type, newId(), undefined, { created: create.length, updated: update.length, skipped: skip, bad: problems.length });
      }
      return { create: create.length, update: update.length, skip, bad: problems.length, problems: problems.slice(0, 50), written };
    });
  } catch (e) {
    throw isUniqueViolation(e) ? new AppError('itemDuplicate') : e;
  }
}
