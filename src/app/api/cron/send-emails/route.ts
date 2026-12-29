import { NextResponse } from 'next/server';
import { processQueue } from '@/modules/email';

export const dynamic = 'force-dynamic';

/**
 * Background email sweep. Call this from an external cron on an interval
 * (cron-job.org, GitHub Actions, Vercel Cron, whatever is cheapest) with:
 *
 *   curl -H "x-cron-secret: $CRON_SECRET" https://<app>/api/cron/send-emails
 *
 * Set CRON_SECRET in the environment to anything long and private. Without
 * it, the route refuses to run so random callers can't drain the queue.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
  if (request.headers.get('x-cron-secret') !== secret) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const result = await processQueue(20);
  return NextResponse.json(result);
}

export const GET = POST;
