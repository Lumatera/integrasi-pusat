import { NextRequest, NextResponse } from 'next/server';
import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { piiFor } from '@/lib/visibility';
import { presetRange } from '@/lib/filters';
import {
  fetchChatsSummaryServer,
  fetchWacommerceOrdersServer,
} from '@/lib/happiness/wacommerce';
import { computeHappinessOverview } from '@/lib/happiness/compute';

export async function GET(req: NextRequest) {
  const me = await getMe();
  if (!me) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const f = findSub('crm', 'happiness');
  if (!f || !canViewSub(me, f.mod, f.sub)) {
    return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const def = presetRange('7d');
  const from = sp.get('from') || def.from;
  const to = sp.get('to') || def.to;

  const [ordersRes, chatsRes] = await Promise.all([
    fetchWacommerceOrdersServer(),
    fetchChatsSummaryServer(),
  ]);

  const dataset = computeHappinessOverview(ordersRes.orders, chatsRes.byDate, from, to);

  return NextResponse.json(piiFor(me, {
    ok: true,
    source: ordersRes.source,
    syncedAt: ordersRes.syncedAt,
    wahaStatus: chatsRes.wahaStatus,
    dataset,
  }));
}
