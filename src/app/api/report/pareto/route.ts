import { validIso } from '@/lib/filters';
import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db, rpc } from '@/lib/db';
import { getMe } from '@/lib/access';
import { formatPareto, type ParetoData } from '@/lib/report/pareto';

// Daily Pareto Sales (DM Slack Pak Jefri 08.30 WIB).
// GET  → pratinjau teks (akun full/CEO, atau x-cron-secret). ?date=YYYY-MM-DD&cut=HH:MM
// POST → kirim ke penerima di ops_settings.pareto_recipients; hanya pg_cron (x-cron-secret dari Vault).
//        Satu kali per (tanggal, penerima) lewat report_delivery_claim; gagal boleh diulang.
// (Tanpa `export const dynamic`: cacheComponents aktif, route yang membaca header otomatis dinamis.)

const REPORT = 'pareto_daily';
const DATE_RE = { test: (v: string) => validIso(v) };
const CUT_RE = /^\d{2}:\d{2}$/;

async function secretOk(req: NextRequest): Promise<boolean> {
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!got) return false;
  const want = await rpc<string | null>('read_secret', { p_name: 'cron_secret' }).catch(() => null);
  if (!want) return false;
  const a = Buffer.from(got); const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function build(date: string | null, cut: string | null) {
  const data = await rpc<ParetoData>('report_pareto_daily', { p_date: date, p_cut: cut });
  // Basis Final Sale = 31 SKU program (0123); gagal → null, laporan tetap terkirim dengan N/A.
  data.final_sale = await rpc<ParetoData['final_sale']>('report_final_sale', { p_h1: data.h1 }).catch(() => null);
  return { data, text: formatPareto(data) };
}

export async function GET(req: NextRequest) {
  const me = await getMe();
  if (!(me && (me.full || me.ceo)) && !(await secretOk(req))) return NextResponse.json({ error: 'Tidak diizinkan' }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const date = DATE_RE.test(sp.get('date') ?? '') ? sp.get('date') : null;
  const cut = CUT_RE.test(sp.get('cut') ?? '') ? sp.get('cut') : null;
  const { text } = await build(date, cut);
  return new NextResponse(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function POST(req: NextRequest) {
  if (!(await secretOk(req))) return NextResponse.json({ error: 'Tidak diizinkan' }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { date?: string; to?: string[] };
  const date = body.date && DATE_RE.test(body.date) ? body.date : null;

  const token = await rpc<string | null>('read_secret', { p_name: 'slack_bot_token' }).catch(() => null);
  if (!token) return NextResponse.json({ error: 'slack_bot_token belum ada di Vault' }, { status: 503 });

  const { data: setting } = await db().from('ops_settings').select('value').eq('key', 'pareto_recipients').maybeSingle();
  const recipients = (Array.isArray(body.to) && body.to.length ? body.to : (setting?.value as string[] | null) ?? [])
    .filter((r) => /^[UCD][A-Z0-9]{6,}$/.test(r));
  if (!recipients.length) return NextResponse.json({ error: 'Penerima kosong' }, { status: 400 });

  const { data, text } = await build(date, null);
  const results: Record<string, string> = {};
  for (const to of recipients) {
    const claimed = await rpc<boolean>('report_delivery_claim', { p_report: REPORT, p_date: data.report_date, p_channel: to });
    if (!claimed) { results[to] = 'sudah terkirim / sedang dikirim'; continue; }
    const res = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', authorization: `Bearer ${token}` },
      body: JSON.stringify({ channel: to, text, unfurl_links: false, unfurl_media: false }),
    }).then((r) => r.json() as Promise<{ ok: boolean; ts?: string; error?: string }>)
      .catch((e: unknown) => ({ ok: false, error: String(e) }) as { ok: boolean; ts?: string; error?: string });
    await db().from('ops_report_deliveries').update(res.ok
      ? { status: 'sent', message_ts: res.ts ?? null, sent_at: new Date().toISOString(), payload: { chars: text.length } }
      : { status: 'failed', error: res.error ?? 'unknown' })
      .eq('report', REPORT).eq('report_date', data.report_date).eq('channel', to);
    results[to] = res.ok ? 'terkirim' : `gagal: ${res.error}`;
  }
  return NextResponse.json({ report_date: data.report_date, results });
}
