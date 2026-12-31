/** Minimal Mustache-like template engine for print formats. Supports:
 *    {{ path.to.value }}        — interpolate a value, HTML-escaped by default
 *    {{{ path.to.value }}}      — raw (do not escape)
 *    {{ money total }}          — helper: {{ helper arg }}
 *    {{#each lines}}...{{/each}} — iterate; inside: {{ this.foo }} or {{ foo }}
 *    {{#if condition}}...{{/if}} — conditional (truthy)
 *    {{#if cond}}..{{else}}..{{/if}} — conditional with else
 *
 *  Deliberately NOT a full Jinja. No arbitrary code execution. No prototype
 *  pollution: path walks use Object.hasOwn only. */

const escapeHtml = (s: unknown): string => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type Helpers = Record<string, (v: unknown, ctx?: unknown) => string>;

function lookup(path: string, scopes: unknown[]): unknown {
  if (path === 'this' || path === '.') return scopes[scopes.length - 1];
  const parts = path.replace(/^this\./, '').split('.');
  for (let s = scopes.length - 1; s >= 0; s--) {
    let cur: unknown = scopes[s];
    let ok = true;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) { ok = false; break; }
      cur = (cur as Record<string, unknown>)[p];
    }
    if (ok) return cur;
  }
  return undefined;
}

function tokenize(src: string): { text?: string; tag?: string }[] {
  const out: { text?: string; tag?: string }[] = [];
  const re = /\{\{\{?\s*([^{}]+?)\s*\}?\}\}/g;
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ text: src.slice(last, m.index) });
    out.push({ tag: m[1]!.trim(), text: m[0]!.startsWith('{{{') ? 'raw' : undefined });
    last = re.lastIndex;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out;
}

export function render(template: string, data: unknown, helpers: Helpers = {}): string {
  const tokens = tokenize(template);
  const out: string[] = [];

  const walk = (from: number, scopes: unknown[], stopAt?: string): number => {
    let i = from;
    while (i < tokens.length) {
      const tok = tokens[i]!;
      if (tok.text && !tok.tag) { out.push(tok.text); i++; continue; }
      const tag = tok.tag!;
      if (stopAt && (tag === stopAt || tag === 'else')) return i;
      if (tag.startsWith('#each ')) {
        const path = tag.slice(6).trim();
        const arr = lookup(path, scopes);
        const bodyStart = i + 1;
        if (Array.isArray(arr) && arr.length) {
          let endIdx = bodyStart;
          for (const item of arr) { endIdx = walk(bodyStart, [...scopes, item], '/each'); }
          i = endIdx + 1;
        } else {
          // Skip the whole block.
          i = skipTo(bodyStart, '/each') + 1;
        }
        continue;
      }
      if (tag.startsWith('#if ')) {
        const path = tag.slice(4).trim();
        const val = lookup(path, scopes);
        const truthy = Array.isArray(val) ? val.length > 0 : !!val;
        const bodyStart = i + 1;
        if (truthy) {
          const branchEnd = walk(bodyStart, scopes, '/if');
          // Skip else branch if present.
          if (tokens[branchEnd]?.tag === 'else') i = skipTo(branchEnd + 1, '/if') + 1;
          else i = branchEnd + 1;
        } else {
          const branchEnd = skipTo(bodyStart, '/if', 'else');
          if (tokens[branchEnd]?.tag === 'else') { i = walk(branchEnd + 1, scopes, '/if') + 1; }
          else i = branchEnd + 1;
        }
        continue;
      }
      // Simple expression: either `helperName arg` or `path.to.value`.
      const raw = tok.text === 'raw';
      const parts = tag.split(/\s+/);
      let value: unknown;
      if (parts.length === 2 && Object.prototype.hasOwnProperty.call(helpers, parts[0]!)) {
        value = helpers[parts[0]!]!(lookup(parts[1]!, scopes), scopes[scopes.length - 1]);
      } else {
        value = lookup(tag, scopes);
      }
      out.push(raw ? String(value ?? '') : escapeHtml(value));
      i++;
    }
    return i;
  };

  const skipTo = (from: number, ...tags: string[]): number => {
    let depth = 0;
    for (let i = from; i < tokens.length; i++) {
      const tt = tokens[i]?.tag;
      if (!tt) continue;
      if (tt.startsWith('#each') || tt.startsWith('#if')) depth++;
      else if (tt === '/each' || tt === '/if') { if (!depth) return i; depth--; }
      else if (depth === 0 && tags.includes(tt)) return i;
    }
    return tokens.length;
  };

  walk(0, [data]);
  return out.join('');
}
