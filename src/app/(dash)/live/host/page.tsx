import Link from 'next/link';
import { requirePage, canEditModule } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters, todayWib } from '@/lib/filters';
import { int, rp, safeDiv } from '@/lib/format';
import { hostTargets } from '@/lib/live-commission';
import { loadLiveMonth, monthLabel, monthOf, monthsInRange } from '../_lib/data';

interface HostRow { host_code: string; per: 'cur' | 'prev'; tt_omzet: number | null; sp_omzet: number | null; tt_sessions: number; sp_sessions: number }
interface RangeData { hosts: HostRow[]; unmapped: { sessions: number; gmv: number | null; detected: { name: string; n: number }[] }; daily: Record<string, unknown>[] }
const n = (v: unknown) => Number(v ?? 0);

export default async function LiveHostPage({ searchParams }: PageProps<'/live/host'>) {
  const me = await requirePage('live', 'host');
  const f = parseFilters(await searchParams);
  let d: RangeData; let months;
  try {
    const ms = monthsInRange(f.from, f.to);
    [d, months] = await Promise.all([
      rpc<RangeData>('dash_live_hosts_range', { p_from: f.from, p_to: f.to }),
      Promise.all(ms.map(async (m) => ({ ...m, data: await loadLiveMonth(m.month) }))),
    ]);
  } catch (e) { return <><PageHead title="Performa Host" f={f} /><ErrorPanel error={e} /></>; }

  const cur = d.hosts.filter((h) => h.per === 'cur'); const prev = d.hosts.filter((h) => h.per === 'prev');
  // Target rentang = target bulanan (manual atau dibagi dari target divisi menurut histori) × hari irisan / hari dalam bulan
  const tHost: Record<string, number> = {}; let tDiv = 0; let tTT = 0; let tSP = 0; let hasDiv = false;
  for (const m of months) {
    const codes = [...new Set([...m.data.history[0].hosts.map((h) => h.host_code), ...cur.map((h) => h.host_code)])];
    const tg = hostTargets(codes, m.data.targets, m.data.history.slice(1));
    const k = m.overlap / m.days;
    if (tg.division != null) { hasDiv = true; tDiv += tg.division * k; tTT += n(tg.divTikTok) * k; tSP += n(tg.divShopee) * k; }
    for (const [h, t] of Object.entries(tg.perHost)) if (t.total != null) tHost[h] = (tHost[h] ?? 0) + t.total * k;
  }
  const ttTotal = cur.reduce((s, r) => s + n(r.tt_omzet), 0); const spTotal = cur.reduce((s, r) => s + n(r.sp_omzet), 0);
  const total = ttTotal + spTotal + n(d.unmapped.gmv);
  const today = todayWib();
  const monthToDate = f.from === `${today.slice(0, 7)}-01` && f.to === today;
  const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const projection = monthToDate ? (total / Number(today.slice(8, 10))) * daysInMonth : null;
  const table = cur.map((r) => {
    const p = prev.find((x) => x.host_code === r.host_code);
    const omzet = n(r.tt_omzet) + n(r.sp_omzet); const po = p ? n(p.tt_omzet) + n(p.sp_omzet) : null;
    const target = tHost[r.host_code] ?? null;
    return { host: r.host_code, sesi: r.tt_sessions + r.sp_sessions, target, omzet, capaian: safeDiv(omzet, target), sebelumnya: po, growth: po ? (omzet - po) / po : null, tiktok: n(r.tt_omzet), shopee: n(r.sp_omzet) };
  }).sort((a, b) => b.omzet - a.omzet);
  const below = table.filter((r) => r.capaian != null && r.capaian < 0.5);
  const trendSrc = months[months.length - 1].data.history;
  const trend = [...trendSrc].reverse().map((h) => ({ bulan: monthLabel(String(h.month).slice(0, 7)), tiktok: h.hosts.reduce((s, x) => s + n(x.tt_omzet), 0), shopee: h.hosts.reduce((s, x) => s + n(x.sp_omzet), 0) }));
  const top = (k: 'tiktok' | 'shopee') => [...table].sort((a, b) => b[k] - a[k]).slice(0, 5).map((r) => ({ host: r.host, omzet: r[k], porsi: safeDiv(r[k], k === 'tiktok' ? ttTotal : spTotal) }));
  return (
    <>
      <PageHead title="Performa Host" desc="Omzet live akun toko per host di rentang filter. Target bulanan diprorata sesuai jumlah hari rentang. Host ditentukan dari mapping manual, spreadsheet host, atau nama di judul live."
        f={f} source="live_sessions (akun toko) + mapping host" />
      {canEditModule(me, 'live') ? <p className="small"><Link href={`/live/pengaturan?bulan=${f.to.slice(0, 7)}`}>Atur host, target, dan kehadiran</Link></p> : null}
      {d.unmapped.sessions ? (
        <div className="notice" role="status">
          {int(d.unmapped.sessions)} sesi ({rp(d.unmapped.gmv ?? 0, true)}) belum punya host{d.unmapped.detected.length ? `, nama terdeteksi: ${d.unmapped.detected.map((x) => x.name).join(', ')}` : ''}. Omzetnya ikut di total tetapi tidak di rincian host.
        </div>
      ) : null}
      <section className="kpis">
        <Kpi lead label="Omzet live total" cur={total} f="rp" note="TikTok + Shopee" />
        <Kpi label="Target periode" cur={hasDiv ? tDiv : null} f="rp" note={hasDiv ? 'target divisi, diprorata' : 'target divisi belum diisi'} />
        <Kpi label="Capaian" cur={hasDiv ? safeDiv(total, tDiv) : null} f="pct" />
        <Kpi label="Omzet TikTok" cur={ttTotal} f="rp" note={`${hasDiv ? `target ${rp(tTT, true)} · ` : ''}porsi ${Math.round((safeDiv(ttTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        <Kpi label="Omzet Shopee" cur={spTotal} f="rp" note={`${hasDiv ? `target ${rp(tSP, true)} · ` : ''}porsi ${Math.round((safeDiv(spTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        {projection != null ? <Kpi label="Proyeksi akhir bulan" cur={projection} f="rp" note={`${today.slice(8, 10)} dari ${daysInMonth} hari`} /> : null}
      </section>
      {below.length ? <div className="notice" role="status">Host di bawah 50% target periode: {below.map((r) => `${r.host} (${Math.round((r.capaian ?? 0) * 100)}%)`).join(', ')}.</div> : null}
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Tren omzet 4 bulan</h2><p>Sampai {monthLabel(monthOf(f.to))}, host terpetakan</p></div>
          <TrendChart data={trend} x="bulan" kind="bar" stacked xInterval={0} series={[{ key: 'tiktok', label: 'TikTok', color: 'var(--tiktok)' }, { key: 'shopee', label: 'Shopee', color: 'var(--shopee)' }]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Omzet harian</h2><p>Semua sesi akun toko</p></div>
          <TrendChart data={d.daily} kind="bar" stacked series={[{ key: 'tiktok', label: 'TikTok', color: 'var(--tiktok)' }, { key: 'shopee', label: 'Shopee', color: 'var(--shopee)' }]} />
        </section>
      </div>
      <div className="grid grid-2">
        <section className="panel stack"><h2>5 besar TikTok</h2>
          <DataTable search={false} rows={top('tiktok')} cols={[{ key: 'host', label: 'Host' }, { key: 'omzet', label: 'Omzet', fmt: 'rp' }, { key: 'porsi', label: 'Porsi', fmt: 'pct' }]} />
        </section>
        <section className="panel stack"><h2>5 besar Shopee</h2>
          <DataTable search={false} rows={top('shopee')} cols={[{ key: 'host', label: 'Host' }, { key: 'omzet', label: 'Omzet', fmt: 'rp' }, { key: 'porsi', label: 'Porsi', fmt: 'pct' }]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Rincian host</h2><p>{table.length} host · pembanding = periode sebelumnya dengan panjang sama</p></div>
        <DataTable rows={table} initialSort={{ key: 'omzet' }} cols={[
          { key: 'host', label: 'Host' },
          { key: 'sesi', label: 'Sesi', fmt: 'int' },
          { key: 'target', label: 'Target periode', fmt: 'rp' },
          { key: 'omzet', label: 'Omzet', fmt: 'rp' },
          { key: 'capaian', label: 'Capaian', fmt: 'pct' },
          { key: 'sebelumnya', label: 'Periode sebelumnya', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'tiktok', label: 'Omzet TikTok', fmt: 'rp' },
          { key: 'shopee', label: 'Omzet Shopee', fmt: 'rp' },
        ]} />
      </section>
    </>
  );
}
