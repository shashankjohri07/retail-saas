import 'server-only';
import { and, asc, desc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { appDb, scoped, type Tx } from '@/db/client';
import { emailQueue } from '@/db/schema';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/id';
import { act, type Caller } from '@/modules/platform';

type Enqueue = { to: string; subject: string; link?: string; bodyText?: string; bodyHtml?: string; businessId?: string | null; priority?: number; sendAfter?: Date; idempotencyKey?: string; refType?: string | null; refId?: string | null };

/** Backoff per attempt: 1m, 5m, 15m, 1h, 6h. */
const BACKOFF_SECONDS = [60, 300, 900, 3600, 21600];
/** Lock sweep window — never resend the same row from two workers at once. */
const CLAIM_WINDOW_MS = 60_000;

const render = (subject: string, link?: string) => {
  const text = link ? `${subject}\n\n${link}\n\nIf you did not request this, you can ignore this email.` : subject;
  const html = link
    ? `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;color:#171717"><h2 style="font-size:18px;margin:0 0 16px">${esc(subject)}</h2><p>Click the button below to continue:</p><p><a href="${esc(link)}" style="display:inline-block;background:#171717;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none">${esc(subject)}</a></p><p style="font-size:13px;color:#737373;margin-top:24px">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(link)}</span></p><p style="font-size:12px;color:#a3a3a3;margin-top:24px">If you did not request this, you can ignore this email.</p></body></html>`
    : `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;color:#171717">${esc(subject)}</body></html>`;
  return { text, html };
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Persist an outbound email. If a provider is configured, we attempt immediate
 * delivery; failures stay queued and the cron worker retries with backoff.
 * Call from server code only — the mail body is rendered here.
 */
export async function enqueueEmail(e: Enqueue) {
  const { text, html } = render(e.subject, e.link);
  // Idempotency: if a key is supplied and already queued, return the existing id
  // without a second send. Lets callers (webhooks, cron, retries) be safely replayed.
  if (e.idempotencyKey) {
    const [found] = await appDb().select({ id: emailQueue.id }).from(emailQueue).where(eq(emailQueue.idempotencyKey, e.idempotencyKey));
    if (found) return found.id;
  }
  const id = newId();
  // Insert bypasses tenant RLS because auth emails have no business — do it via the
  // admin pool, not a scoped transaction. app_user role still owns the table.
  await appDb().insert(emailQueue).values({
    id,
    businessId: e.businessId ?? null,
    recipient: e.to, subject: e.subject, link: e.link ?? null,
    bodyText: text, bodyHtml: html,
    priority: e.priority ?? 5,
    sendAfter: e.sendAfter ?? new Date(),
    idempotencyKey: e.idempotencyKey ?? null,
    refType: e.refType ?? null,
    refId: e.refId ?? null,
  });

  // Best-effort immediate send so password-reset links feel instant.
  await trySendOne(id).catch((err) => console.error('[mail] immediate send failed', err));
  return id;
}

/** Called by the provider webhook when a sent email is delivered, bounced, or opened. */
export async function recordDeliveryEvent(providerMessageId: string, event: 'delivered' | 'bounced' | 'complained' | 'opened' | 'clicked') {
  const terminal: Record<string, 'delivered' | 'bounced' | 'complained' | undefined> = { delivered: 'delivered', bounced: 'bounced', complained: 'complained' };
  const nextStatus = terminal[event];
  await appDb().update(emailQueue).set({
    lastEvent: event, lastEventAt: new Date(),
    ...(nextStatus ? { status: nextStatus } : {}),
  }).where(eq(emailQueue.providerMessageId, providerMessageId));
}

/** Send one queued row; swallows its own errors, writes outcome to the row. */
async function trySendOne(id: string) {
  const [row] = await appDb().update(emailQueue)
    .set({ status: 'sending', attempts: sql`${emailQueue.attempts} + 1` })
    .where(and(eq(emailQueue.id, id), inArray(emailQueue.status, ['queued', 'failed'])))
    .returning();
  if (!row) return;
  const result = await deliver(row.recipient, row.subject, row.bodyText ?? row.subject, row.bodyHtml ?? '');
  if (result.ok) {
    await appDb().update(emailQueue).set({ status: 'sent', sentAt: new Date(), lastError: null, providerMessageId: result.messageId ?? null }).where(eq(emailQueue.id, id));
  } else {
    const giveUp = row.attempts >= row.maxAttempts;
    const retryIn = BACKOFF_SECONDS[Math.min(row.attempts - 1, BACKOFF_SECONDS.length - 1)] ?? 3600;
    await appDb().update(emailQueue).set({
      status: giveUp ? 'failed' : 'queued',
      sendAfter: new Date(Date.now() + retryIn * 1000),
      lastError: result.error,
    }).where(eq(emailQueue.id, id));
  }
}

/** Background sweep: used by the /api/cron/send-emails route. */
export async function processQueue(limit = 20) {
  const now = new Date();
  // Claim ready rows (queued/failed within budget, due now, and not already being sent
  // by another worker in the last minute).
  const claimCutoff = new Date(now.getTime() - CLAIM_WINDOW_MS);
  const claimed = await appDb().update(emailQueue)
    .set({ status: 'sending', attempts: sql`${emailQueue.attempts} + 1` })
    .where(and(
      or(eq(emailQueue.status, 'queued'), and(eq(emailQueue.status, 'failed'), sql`${emailQueue.attempts} < ${emailQueue.maxAttempts}`))!,
      lte(emailQueue.sendAfter, now),
      lte(emailQueue.sendAfter, claimCutoff),
    ))
    .returning();
  const sliced = claimed.sort((a, b) => a.priority - b.priority || +a.sendAfter - +b.sendAfter).slice(0, limit);

  const outcomes = await Promise.all(sliced.map(async (row) => {
    const r = await deliver(row.recipient, row.subject, row.bodyText ?? row.subject, row.bodyHtml ?? '');
    if (r.ok) {
      await appDb().update(emailQueue).set({ status: 'sent', sentAt: new Date(), lastError: null, providerMessageId: r.messageId ?? null }).where(eq(emailQueue.id, row.id));
      return 'sent' as const;
    }
    const giveUp = row.attempts >= row.maxAttempts;
    const retryIn = BACKOFF_SECONDS[Math.min(row.attempts - 1, BACKOFF_SECONDS.length - 1)] ?? 3600;
    await appDb().update(emailQueue).set({
      status: giveUp ? 'failed' : 'queued',
      sendAfter: new Date(Date.now() + retryIn * 1000),
      lastError: r.error,
    }).where(eq(emailQueue.id, row.id));
    return giveUp ? 'failed' : 'retry' as const;
  }));
  return { picked: sliced.length, sent: outcomes.filter((o) => o === 'sent').length, failed: outcomes.filter((o) => o === 'failed').length };
}

/** Low-level HTTP call to the provider. Returns ok/error without throwing. */
async function deliver(to: string, subject: string, text: string, html: string): Promise<{ ok: true; messageId?: string } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[mail] ${subject} -> ${to}`);
      return { ok: true };
    }
    return { ok: false, error: 'RESEND_API_KEY not set' };
  }
  const from = process.env.MAIL_FROM || 'Retail SaaS <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html, text }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null) as { id?: string } | null;
      return { ok: true, messageId: data?.id };
    }
    const body = await res.text().catch(() => '');
    return { ok: false, error: `${res.status} ${body.slice(0, 500)}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 500) };
  }
}

/** Admin: this business's outbound emails, newest first. */
export const listEmails = (caller: Caller, limit = 200) =>
  act(caller, 'email.read', ({ tx }) => tx.select({
    id: emailQueue.id, recipient: emailQueue.recipient, subject: emailQueue.subject,
    status: emailQueue.status, attempts: emailQueue.attempts, maxAttempts: emailQueue.maxAttempts,
    lastError: emailQueue.lastError, lastEvent: emailQueue.lastEvent, lastEventAt: emailQueue.lastEventAt,
    sendAfter: emailQueue.sendAfter, createdAt: emailQueue.createdAt, sentAt: emailQueue.sentAt,
  }).from(emailQueue).orderBy(desc(emailQueue.createdAt)).limit(limit));

export const getEmail = (caller: Caller, id: string) =>
  act(caller, 'email.read', async ({ tx }) => (await tx.select().from(emailQueue).where(eq(emailQueue.id, id)))[0] ?? null);

/** Admin: requeue a failed email for the worker to try again now. */
export const retryEmail = (caller: Caller, id: string) =>
  act(caller, 'email.write', async ({ tx, audit }) => {
    const [row] = await tx.update(emailQueue)
      .set({ status: 'queued', sendAfter: new Date(), lastError: null, attempts: 0 })
      .where(and(eq(emailQueue.id, id), inArray(emailQueue.status, ['failed', 'cancelled'])))
      .returning({ id: emailQueue.id });
    if (!row) throw new AppError('notFound');
    await audit('email.retry', 'email', id);
  });

/** Send one email tied to a specific record. Used by the Email button on every doctype. */
export const sendDocEmail = (caller: Caller, input: { refType: string; refId: string; to: string; subject: string; body: string; link?: string }) =>
  act(caller, 'email.write', async ({ audit }) => {
    if (!input.to.includes('@')) throw new AppError('invalid', 'bad email');
    const id = await enqueueEmail({
      businessId: caller.businessId,
      to: input.to, subject: input.subject,
      link: input.link,
      bodyText: input.body,
      bodyHtml: `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#171717;white-space:pre-wrap">${escHtml(input.body)}${input.link ? `<p style="margin-top:24px"><a href="${escHtml(input.link)}" style="display:inline-block;background:#171717;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none">${escHtml(input.subject)}</a></p>` : ''}</body></html>`,
      refType: input.refType, refId: input.refId,
    });
    await audit('email.sendDoc', input.refType, input.refId, null, { to: input.to, subject: input.subject });
    return { id };
  });

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** The emails sent for one specific record, newest first. Shows the per-doc history. */
export const listEmailsForRef = (caller: Caller, refType: string, refId: string) =>
  act(caller, 'email.read', ({ tx }) => tx.select({
    id: emailQueue.id, recipient: emailQueue.recipient, subject: emailQueue.subject,
    status: emailQueue.status, lastEvent: emailQueue.lastEvent, sentAt: emailQueue.sentAt,
    createdAt: emailQueue.createdAt, lastError: emailQueue.lastError,
  }).from(emailQueue).where(and(eq(emailQueue.refType, refType), eq(emailQueue.refId, refId))).orderBy(desc(emailQueue.createdAt)));

export const cancelEmail = (caller: Caller, id: string) =>
  act(caller, 'email.write', async ({ tx, audit }) => {
    const [row] = await tx.update(emailQueue)
      .set({ status: 'cancelled' })
      .where(and(eq(emailQueue.id, id), inArray(emailQueue.status, ['queued', 'failed'])))
      .returning({ id: emailQueue.id });
    if (!row) throw new AppError('notFound');
    await audit('email.cancel', 'email', id);
  });
