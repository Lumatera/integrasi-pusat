import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { maskPii, seesPii } from '@/lib/visibility';

type LegacyHandler = (
  req: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  },
  res: {
    statusCode: number;
    setHeader: (name: string, value: string) => void;
    end: (chunk?: string | Uint8Array) => void;
  },
) => Promise<unknown>;

// Username staff CRM yang boleh broadcast (huruf kecil). Harus juga anggota divisi CRM.
export const BROADCAST_STAFF = ['tri'];
export function canBroadcast(me: { full: boolean; division: string | null; divisionRole: string | null; username: string }): boolean {
  if (me.full) return true;
  if (me.division !== 'crm') return false;
  return me.divisionRole === 'leader' || BROADCAST_STAFF.includes(me.username.toLowerCase());
}

export async function runLegacyHandler(
  req: NextRequest,
  handler: LegacyHandler,
  _subKey: 'overview' | 'cdp' | 'live-chat' | 'broadcast' = 'cdp',
): Promise<NextResponse> {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('crm', 'happiness');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  // Data pembeli utuh hanya untuk divisi CRM & developer. Peninjau lain (CEO): hanya baca, nama/nomor disamarkan,
  // dan media chat (foto/berkas dari pelanggan) tidak dibuka.
  const pii = seesPii(me);
  if (!pii && req.method !== 'GET' && req.method !== 'HEAD') {
    return NextResponse.json({ ok: false, error: 'Akun ini hanya bisa melihat Customer Happiness.' }, { status: 403 });
  }
  // Broadcast (kirim/jadwalkan/ubah/hapus) ke banyak pelanggan: akses penuh, leader CRM, dan staff CRM yang
  // ditunjuk (keputusan 17 Des 2026: hanya Tri). Staff CRM lain tetap bisa melihat.
  // Juga GET ?runId= (paksa kirim sekarang). Kiriman massal Broadcast Studio lewat /api/broadcast/send (subKey broadcast).
  const isWrite = req.method !== 'GET' && req.method !== 'HEAD';
  const broadcastAct = _subKey === 'broadcast' && (isWrite || req.nextUrl.searchParams.has('runId'));
  if (broadcastAct && !canBroadcast(me)) {
    return NextResponse.json({ ok: false, error: 'Broadcast hanya untuk leader CRM dan staff yang ditunjuk.' }, { status: 403 });
  }
  if (!pii && req.nextUrl.pathname.startsWith('/api/waha/media')) {
    return NextResponse.json({ ok: false, error: 'Media chat pelanggan hanya untuk divisi CRM.' }, { status: 403 });
  }

  let bodyText: string | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    bodyText = await req.text();
  }

  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v;
  });
  // Tanda internal hanya boleh dipasang server, tidak pernah dari klien.
  for (const k of Object.keys(headers)) if (k.startsWith('x-pi-')) delete headers[k];
  // Yang tidak boleh broadcast hanya boleh MEMBALAS chat yang sudah ada pesan masuk dari pelanggan (dicek send.mjs ke WAHA),
  // supaya /api/waha/send tidak bisa dipakai sebagai jalur broadcast (audit 17 Des #12).
  if (_subKey === 'live-chat' && req.method === 'POST' && !canBroadcast(me)) headers['x-pi-reply-only'] = '1';

  const resHeaders = new Headers();
  let statusCode = 200;
  let responseBody: string | Uint8Array | null = null;

  const fakeReq = {
    method: req.method,
    url: `${req.nextUrl.pathname}${req.nextUrl.search}`,
    headers,
    body: bodyText,
  };

  const fakeRes = {
    set statusCode(code: number) {
      statusCode = code;
    },
    get statusCode() {
      return statusCode;
    },
    setHeader(name: string, value: string) {
      resHeaders.set(name, value);
    },
    end(chunk?: string | Uint8Array) {
      if (chunk === undefined) return;
      if (typeof chunk === 'string') {
        responseBody = chunk;
      } else {
        responseBody = new Uint8Array(chunk);
      }
    },
  };

  await handler(fakeReq, fakeRes);
  if (statusCode === 204 || statusCode === 304) {
    return new NextResponse(null, { status: statusCode, headers: resHeaders });
  }
  if (!resHeaders.has('Content-Type')) {
    resHeaders.set('Content-Type', 'application/json; charset=utf-8');
  }

  // Samarkan sebelum keluar dari server; respons non-JSON (jarang) ditolak supaya tidak ada data mentah yang lolos.
  if (!pii && responseBody !== null) {
    const text = typeof responseBody === 'string' ? responseBody : new TextDecoder().decode(responseBody);
    try {
      responseBody = JSON.stringify(maskPii(JSON.parse(text)));
      resHeaders.delete('Content-Length');
    } catch {
      return NextResponse.json({ ok: false, error: 'Respons ini tidak bisa ditampilkan untuk akun lihat saja.' }, { status: 403 });
    }
  }

  const bodyInit: BodyInit | null =
    responseBody === null
      ? ''
      : typeof responseBody === 'string'
      ? responseBody
      : Buffer.from(responseBody);

  return new NextResponse(bodyInit, {
    status: statusCode,
    headers: resHeaders,
  });
}
