import { NextRequest, NextResponse } from 'next/server';
import { canViewSub, getMe } from '@/lib/access';
import { buildLiveCreativeDataset } from '@/lib/creative/live-dataset';
import { findSub } from '@/lib/modules';

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('creative', 'studio');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const forceSync = req.nextUrl.searchParams.get('sync') === '1';
    const result = await buildLiveCreativeDataset({
      syncIfStale: true,
      forceSync,
    });
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal memuat dataset Creative';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
