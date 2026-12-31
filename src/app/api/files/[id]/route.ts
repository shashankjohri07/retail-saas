import { NextResponse } from 'next/server';
import { requireCaller } from '@/lib/session';
import { downloadFile } from '@/modules/files';

export const dynamic = 'force-dynamic';

/** Serve one attachment — RLS ensures only the owning business can read it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const [caller, { id }] = await Promise.all([requireCaller(), params]);
  try {
    const file = await downloadFile(caller, id);
    const body = new Uint8Array(file.content);
    return new NextResponse(body, {
      status: 200,
      headers: {
        'content-type': file.mimeType || 'application/octet-stream',
        'content-disposition': `inline; filename="${encodeURIComponent(file.filename)}"`,
        'content-length': String(body.byteLength),
        'cache-control': file.isPrivate ? 'private, no-store' : 'private, max-age=60',
      },
    });
  } catch {
    return NextResponse.json({ error: 'notFound' }, { status: 404 });
  }
}
