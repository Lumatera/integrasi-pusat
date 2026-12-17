import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub, canEditModule } from '@/lib/access';
import { findSub } from '@/lib/modules';

const ALLOWED_TABLE_METHODS: Record<string, Set<string>> = {
  mzq0zxoskr7u3i3: new Set(['GET', 'POST', 'PATCH']), // official_videos
  mourg861zjqj4f6: new Set(['GET']), // products
  m1ilq87ljfnz2c7: new Set(['GET']), // daily_pacing
  mlki3henyvqbt7p: new Set(['GET', 'POST', 'PATCH']), // summaries & monthly targets
  mn812eldicl93k9: new Set(['GET', 'POST', 'PATCH', 'DELETE']), // market_references
};

const RECORDS_PATH_RE = /^api\/v2\/tables\/([a-z0-9]+)\/records$/;

async function proxyNoco(
  req: NextRequest,
  context: { params: Promise<{ subpath: string[] }> },
) {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('creative', 'studio');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  // Tulis (POST/PATCH/DELETE) hanya untuk yang boleh mengedit modul Creative; staff cukup melihat (audit #10)
  if (req.method !== 'GET' && !canEditModule(me, 'creative')) {
    return NextResponse.json({ error: 'Hanya leader Creative yang boleh mengubah data.' }, { status: 403 });
  }

  const nocoUrl = (
    process.env.NOCODB_URL ||
    process.env.VITE_NOCODB_URL ||
    'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io'
  ).replace(/\/$/, '');
  const nocoToken = process.env.NOCODB_TOKEN || process.env.VITE_NOCODB_TOKEN || '';
  if (!nocoToken) {
    return NextResponse.json({ error: 'NOCODB_TOKEN is not configured.' }, { status: 500 });
  }

  const { subpath } = await context.params;
  const subPath = (subpath || []).join('/').replace(/^\/+/, '');
  let decoded = '';
  try {
    decoded = decodeURIComponent(subPath);
  } catch {
    return NextResponse.json({ error: 'Malformed path' }, { status: 400 });
  }

  if (decoded.includes('..') || decoded.includes('\\')) {
    return NextResponse.json({ error: 'Forbidden NocoDB path' }, { status: 403 });
  }

  const match = RECORDS_PATH_RE.exec(subPath);
  if (!match) {
    return NextResponse.json({ error: 'Forbidden NocoDB endpoint' }, { status: 403 });
  }

  const tableId = match[1];
  const allowedMethods = ALLOWED_TABLE_METHODS[tableId];
  if (!allowedMethods) {
    return NextResponse.json({ error: 'Forbidden NocoDB table' }, { status: 403 });
  }
  if (!allowedMethods.has(req.method)) {
    return NextResponse.json({ error: 'Method not allowed for this table' }, { status: 405 });
  }

  const search = req.nextUrl.search || '';
  const targetUrl = `${nocoUrl}/${subPath}${search}`;

  try {
    const headers: Record<string, string> = { 'xc-token': nocoToken };
    const ct = req.headers.get('content-type');
    if (ct) headers['Content-Type'] = ct;

    const fetchOptions: RequestInit = { method: req.method, headers };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const bodyText = await req.text();
      if (bodyText) {
        fetchOptions.body = bodyText;
        if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
      }
    }

    const upstream = await fetch(targetUrl, fetchOptions);
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Failed to reach NocoDB upstream',
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 502 },
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ subpath: string[] }> },
) {
  return proxyNoco(req, context);
}
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ subpath: string[] }> },
) {
  return proxyNoco(req, context);
}
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ subpath: string[] }> },
) {
  return proxyNoco(req, context);
}
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ subpath: string[] }> },
) {
  return proxyNoco(req, context);
}
