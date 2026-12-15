import { NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { piiFor } from '@/lib/visibility';
import { fetchWacommerceOrdersServer } from '@/lib/happiness/wacommerce';

export async function GET() {
  const me = await getMe();
  if (!me) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const f = findSub('crm', 'happiness');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  const res = await fetchWacommerceOrdersServer();
  return NextResponse.json(piiFor(me, {
    ok: true,
    source: res.source,
    syncedAt: res.syncedAt,
    reason: res.reason,
    data: res.orders,
  }));
}
