import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';

function isValidTikTokUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'tiktok.com' || host.endsWith('.tiktok.com');
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('creative', 'studio');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = (req.nextUrl.searchParams.get('url') || '').trim();
  if (!url || !isValidTikTokUrl(url)) {
    return NextResponse.json({ error: 'Parameter url TikTok tidak valid.' }, { status: 400 });
  }

  try {
    const upstream = await fetch(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
    );
    if (!upstream.ok) {
      return NextResponse.json({ error: `Upstream ${upstream.status}` }, { status: 502 });
    }
    const json = (await upstream.json()) as {
      code?: number;
      msg?: string;
      data?: { play?: string; cover?: string; duration?: number };
    };
    if (json?.code !== 0 || !json?.data?.play) {
      return NextResponse.json(
        { error: json?.msg || 'Stream video tidak ditemukan.' },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        playUrl: json.data.play,
        coverUrl: json.data.cover || '',
        duration: json.data.duration || 0,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 's-maxage=1800, stale-while-revalidate=3600' },
      },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal mengambil stream video.' },
      { status: 500 },
    );
  }
}
