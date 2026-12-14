import snapshotOrders from './wacommerceOrdersSnapshot.json';

export interface WacommerceOrderRecord {
  id: string;
  createdAt: string;
  updatedAt?: string;
  handledByName: string;
  customerName?: string;
  totalPayment: number;
  shipping: number;
  paymentStatus: string;
  phone?: string;
  campaignName?: string;
  sourceChannel?: string;
  courier?: string;
  trackingNumber?: string;
  orderStatus?: string;
}

export interface DailyChatSummary {
  total: number;
  leadBaru: number;
  hotLead: number;
  waitingPayment: number;
  paid: number;
  afterSales?: number;
  repeatTag?: number;
  failed?: number;
  wahaLeads?: number;
  wacLeads?: number;
  overlapCount?: number;
}

export type WahaSyncStatus = 'WORKING' | 'FAILED' | 'OFFLINE';

const DEFAULT_WAHA_URL =
  'http://my-first-project-wahatri-hio63t-b2eea6-103-253-245-232.sslip.io';

function normalizePhone(raw: unknown): string {
  let d = String(raw || '')
    .split('@')[0]
    .replace(/[^0-9]/g, '');
  if (d.length < 8) return '';
  if (d.startsWith('6208')) d = '628' + d.slice(4);
  else if (d.startsWith('08')) d = '628' + d.slice(2);
  else if (d.startsWith('8')) d = '62' + d;
  return d;
}

function toWibDate(ms: number): string {
  return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function getCrmApiKey(): string {
  return process.env.CRM_API_KEY || process.env.VITE_CRM_API_KEY || '';
}

function mapRawOrders(raw: unknown[]): WacommerceOrderRecord[] {
  return raw.map((item) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const handled = o.handledBy as Record<string, unknown> | undefined;
    const customer = o.customer as Record<string, unknown> | undefined;
    const tracking = o.tracking as Record<string, unknown> | undefined;
    return {
      id: String(o.id ?? o.orderNumber ?? ''),
      createdAt: String(o.createdAt ?? ''),
      updatedAt: o.updatedAt ? String(o.updatedAt) : undefined,
      handledByName: String(
        o.handledByName ?? handled?.name ?? o.csName ?? 'Unassigned',
      ),
      customerName: String(o.customerName ?? customer?.name ?? ''),
      totalPayment: Number(o.totalPayment ?? o.total ?? 0),
      shipping: Number(o.shipping ?? o.shippingCost ?? 0),
      paymentStatus: String(o.paymentStatus ?? 'UNPAID').toUpperCase(),
      phone: String(o.phone ?? o.customerPhone ?? customer?.phone ?? ''),
      campaignName: String(o.campaignName ?? ''),
      sourceChannel: String(o.sourceChannel ?? ''),
      courier: String(o.courier ?? ''),
      trackingNumber: String(o.trackingNumber ?? tracking?.number ?? ''),
      orderStatus: String(o.orderStatus ?? ''),
    };
  });
}

export async function fetchWacommerceOrdersServer(): Promise<{
  orders: WacommerceOrderRecord[];
  source: 'live' | 'snapshot';
  syncedAt: string;
  reason?: string;
}> {
  const apiKey = getCrmApiKey();
  const syncedAt = new Date().toISOString();
  let reason = apiKey ? 'unknown' : 'missing_crm_api_key';

  if (apiKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch('https://dashboard.wacommerce.id/api/public/v1/orders', {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
          signal: controller.signal,
          next: { revalidate: 60 },
        });
        if (res.ok) {
          const json = (await res.json()) as { data?: unknown[]; orders?: unknown[] } | unknown[];
          const arr = Array.isArray(json)
            ? json
            : Array.isArray(json?.data)
            ? json.data
            : Array.isArray(json?.orders)
            ? json.orders
            : [];
          if (arr.length > 0) {
            return { orders: mapRawOrders(arr), source: 'live', syncedAt };
          }
          reason = 'empty_orders_array';
        } else {
          reason = `http_${res.status}`;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      reason = err instanceof Error ? err.message : 'fetch_error';
    }
  }

  const snapArr = Array.isArray(snapshotOrders)
    ? snapshotOrders
    : ((snapshotOrders as { data?: unknown[] })?.data ?? []);
  return {
    orders: mapRawOrders(snapArr),
    source: 'snapshot',
    syncedAt,
    reason,
  };
}

export async function fetchChatsSummaryServer(): Promise<{
  byDate: Record<string, DailyChatSummary>;
  wahaStatus: WahaSyncStatus;
}> {
  const baseUrl = (
    process.env.WAHA_URL ||
    process.env.VITE_WAHA_URL ||
    DEFAULT_WAHA_URL
  ).replace(/\/$/, '');
  const wahaKey = process.env.WAHA_API_KEY || process.env.VITE_WAHA_API_KEY || '';
  const byDate: Record<string, DailyChatSummary> = {};
  let wahaStatus: WahaSyncStatus = 'OFFLINE';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(`${baseUrl}/api/default/chats/overview?limit=100&offset=0`, {
        headers: { 'X-Api-Key': wahaKey, Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
      });
      if (res.status === 422) {
        wahaStatus = 'FAILED';
      } else if (res.ok) {
        wahaStatus = 'WORKING';
        const arr = (await res.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(arr)) {
          const seenByDate: Record<string, Set<string>> = {};
          for (const c of arr) {
            const idStr = String(c?.id ?? '');
            if (!idStr || idStr.includes('status@broadcast') || idStr.endsWith('@g.us')) continue;
            const phone = normalizePhone(idStr);
            if (!phone) continue;
            const lastMsg = c?.lastMessage as Record<string, unknown> | undefined;
            const rawTs = Number(lastMsg?.timestamp ?? c?.conversationTimestamp ?? c?.timestamp ?? 0);
            const ms = rawTs > 1e12 ? rawTs : rawTs * 1000;
            if (!ms) continue;
            const date = toWibDate(ms);
            if (!seenByDate[date]) seenByDate[date] = new Set();
            seenByDate[date].add(phone);
          }
          for (const [date, phones] of Object.entries(seenByDate)) {
            byDate[date] = {
              total: phones.size,
              leadBaru: phones.size,
              hotLead: 0,
              waitingPayment: 0,
              paid: 0,
              wahaLeads: phones.size,
            };
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    wahaStatus = 'OFFLINE';
  }

  return { byDate, wahaStatus };
}
