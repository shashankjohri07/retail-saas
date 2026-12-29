import { NextResponse } from 'next/server';
import { recordDeliveryEvent } from '@/modules/email';

export const dynamic = 'force-dynamic';

const KNOWN: Record<string, 'delivered' | 'bounced' | 'complained' | 'opened' | 'clicked'> = {
  'email.delivered': 'delivered',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.opened': 'opened',
  'email.clicked': 'clicked',
};

/**
 * Resend sends event callbacks here. Configure the webhook URL and secret in
 * the Resend dashboard, then set RESEND_WEBHOOK_SECRET to the same value.
 * Signature header is a hex HMAC-SHA256 of the raw body with that secret.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'webhook not configured' }, { status: 503 });

  const raw = await request.text();
  const signature = request.headers.get('svix-signature') || request.headers.get('resend-signature') || '';
  const expected = await hmac(secret, raw);
  if (!timingSafeEqual(signature, expected)) return NextResponse.json({ error: 'bad signature' }, { status: 401 });

  const payload = JSON.parse(raw) as { type?: string; data?: { email_id?: string } };
  const kind = payload.type && KNOWN[payload.type];
  const providerMessageId = payload.data?.email_id;
  if (kind && providerMessageId) await recordDeliveryEvent(providerMessageId, kind);
  return NextResponse.json({ ok: true });
}

async function hmac(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
