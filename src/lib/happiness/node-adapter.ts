import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';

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
    end: (chunk?: string) => void;
  },
) => Promise<unknown>;

export async function runLegacyHandler(
  req: NextRequest,
  handler: LegacyHandler,
  subKey: 'overview' | 'cdp' = 'cdp',
): Promise<NextResponse> {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('happiness', subKey);
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  let bodyText: string | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    bodyText = await req.text();
  }

  const headers: Record<string, string> = {};
  const resHeaders = new Headers();
  let statusCode = 200;
  let responseBody = '';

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
    end(chunk?: string) {
      if (chunk !== undefined) responseBody = String(chunk);
    },
  };

  await handler(fakeReq, fakeRes);
  if (!resHeaders.has('Content-Type')) {
    resHeaders.set('Content-Type', 'application/json; charset=utf-8');
  }

  return new NextResponse(responseBody, {
    status: statusCode,
    headers: resHeaders,
  });
}
