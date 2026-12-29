import 'server-only';
import { appendFile, mkdir } from 'node:fs/promises';

/**
 * Sends transactional email.
 *
 * Production: uses Resend HTTP API when RESEND_API_KEY is set.
 * Development / missing key: logs to console and .data/mail.log.
 *
 * Env vars:
 *   RESEND_API_KEY  — https://resend.com/api-keys
 *   MAIL_FROM       — verified sender, e.g. "Retail SaaS <no-reply@yourdomain.com>".
 *                     Falls back to "onboarding@resend.dev" (Resend test sender,
 *                     only delivers to the account owner's email).
 */
export async function sendMail(to: string, subject: string, link: string) {
  const body = renderBody(subject, link);
  console.log(`[mail] ${subject} -> ${to}\n  ${link}`);

  if (process.env.NODE_ENV !== 'production') {
    try {
      await mkdir('.data', { recursive: true });
      await appendFile('.data/mail.log', `${new Date().toISOString()}\t${to}\t${subject}\t${link}\n`);
    } catch { /* dev-only, ignore */ }
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;

  const from = process.env.MAIL_FROM || 'Retail SaaS <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html: body.html, text: body.text }),
    });
    if (!res.ok) console.error(`[mail] resend failed ${res.status}: ${await res.text().catch(() => '')}`);
  } catch (e) {
    console.error('[mail] resend network error', e);
  }
}

function renderBody(subject: string, link: string) {
  const text = `${subject}\n\n${link}\n\nIf you did not request this, you can ignore this email.`;
  const html = `<!doctype html>
<html><body style="font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;color:#171717">
  <h2 style="font-size:18px;margin:0 0 16px">${escapeHtml(subject)}</h2>
  <p style="margin:0 0 20px">Click the button below to continue:</p>
  <p><a href="${escapeAttr(link)}" style="display:inline-block;background:#171717;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none">${escapeHtml(subject)}</a></p>
  <p style="font-size:13px;color:#737373;margin-top:24px">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(link)}</span></p>
  <p style="font-size:12px;color:#a3a3a3;margin-top:24px">If you did not request this, you can ignore this email.</p>
</body></html>`;
  return { html, text };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const escapeAttr = escapeHtml;
