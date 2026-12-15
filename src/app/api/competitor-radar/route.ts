import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import handler from '@/lib/creative/competitor-radar.mjs';

async function runRadar(req: NextRequest) {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('creative', 'studio');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const query: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((v, k) => {
    query[k] = v;
  });

  const body = req.method === 'POST' ? await req.text() : undefined;
  const resHeaders = new Headers();
  let statusCode = 200;
  let jsonBody: unknown = {};

  const fakeReq = { method: req.method, query, body };
  const fakeRes = {
    setHeader(name: string, value: string) {
      resHeaders.set(name, value);
    },
    status(code: number) {
      statusCode = code;
      return fakeRes;
    },
    json(data: unknown) {
      jsonBody = data;
      return fakeRes;
    },
  };

  await handler(fakeReq, fakeRes);
  return NextResponse.json(jsonBody, { status: statusCode, headers: resHeaders });
}

export async function GET(req: NextRequest) {
  return runRadar(req);
}
export async function POST(req: NextRequest) {
  return runRadar(req);
}
