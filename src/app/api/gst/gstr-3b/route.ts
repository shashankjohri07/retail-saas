import { NextResponse } from 'next/server';
import { requireCaller } from '@/lib/session';
import { gstr3b } from '@/modules/gst';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return new NextResponse('bad range', { status: 400 });
  const caller = await requireCaller();
  const data = await gstr3b(caller, from, to);
  return NextResponse.json(data);
}
