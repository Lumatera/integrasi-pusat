import Link from 'next/link';
import { requirePage, canEditModule } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db, rpc } from '@/lib/db';
import { parseFilters, todayWib } from '@/lib/filters';
import { int, pct, rp, safeDiv } from '@/lib/format';
import { hostTargets } from '@/lib/live-commission';
import { loadLiveMonth, monthLabel, monthOf, monthsInRange } from '../_lib/data';

interface HostRow { host_code: string; per: 'cur' | 'prev'; tt_omzet: number | null; sp_omzet: number | null; tt_sessions: number; sp_sessions: number }
interface RangeData { hosts: HostRow[]; unmapped: { sessions: number; gmv: number | null; detected: { name: string; n: number }[] }; daily: Record<string, unknown>[] }
const n = (v: unknown) => Number(v ?? 0);

export default async function LiveHostPage({ searchParams }: PageProps<'/live/host'>) {
  const me = await requirePage('live', 'host');
  const sp = await searchParams;
  const f = parseFilters(sp);
  // ?host=KODE: daftar sesi host itu di rentang filter, masing-masing bisa dibuka ke detail sesi.
  const pick = typeof sp.host === 'string' ? sp.host.slice(0, 40).toUpperCase() : '';
  const qs = (host: string) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(sp)) if (k !== 'host' && typeof v === 'string') u.set(k, v); u.set('host', host); return `/live/host?${u}#sesi-host`; };
  const hostSessions = pick ? ((await db().from('live_sessions_host')
    .select('platform, session_id, title, start_time, duration_min, gmv, orders, viewers, peak_viewers, conversion_rate')
    .eq('host_code', pick).gte('session_date', f.from).lte('session_date', f.to).order('start_time', { ascending: false }).limit(300)).data ?? [])
    .map((r) => ({ ...r, detail: `/live/sesi?p=${r.platform}&id=${encodeURIComponent(String(r.session_id))}` })) : [];
  let d: RangeData; let months;
  try {
    const ms = monthsInRange(f.from, f.to);
    [d, months] = await Promise.all([
      rpc<RangeData>('dash_live_hosts_range', { p_from: f.from, p_to: f.to }),
      Promise.all(ms.map(async (m) => ({ ...m, data: await loadLiveMonth(m.month) }))),
    ]);
  } catch (e) { return <><PageHead title="Performa Host" f={f} /><ErrorPanel error={e} /></>; }

  // Forecast bulan target (bulan tanggal akhir filter): omzet harian dari tanggal 1 sampai hari ini / akhir bulan
  const fMonth = f.to.slice(0, 7);
  const fDays = new Date(Number(fMonth.slice(0, 4)), Number(fMonth.slice(5, 7)), 0).getDate();
  const fEnd = `${fMonth}-${String(fDays).padStart(2, '0')}`;
  const todayF = todayWib();
  const fUntil = todayF < fEnd ? todayF : fEnd;
  let fDaily: Record<string, unknown>[] = [];
  if (fUntil >= `${fMonth}-01`) {
    fDaily = f.from === `${fMonth}-01` && f.to === fUntil ? d.daily
      : (await rpc<RangeData>('dash_live_hosts_range', { p_from: `${fMonth}-01`, p_to: fUntil }).catch(() => ({ daily: [] as Record<string, unknown>[] }) as unknown as RangeData)).daily;
  }
  const cur = d.hosts.filter((h) => h.per === 'cur'); const prev = d.hosts.filter((h) => h.per === 'prev');
  // Target = target bulanan penuh (tidak diprorata) dari bulan tanggal akhir filter: "Hari ini" → bulan berjalan,
  // filter di bulan tertentu → target bulan itu.
  // "tExp" = target yang semestinya sudah tercapai sesuai hari di rentang, dipakai untuk peringatan host tertinggal.
  type HT = { tt: number | null; sp: number | null; total: number | null; exp: number };
  const tHost: Record<string, HT> = {}; let tDiv = 0; let tTT = 0; let tSP = 0; let hasDiv = false; let hasTT = false; let hasSP = false;
  const last = months[months.length - 1];
  for (const m of months) {
    const isLast = m === last;
    const codes = [...new Set([...m.data.history[0].hosts.map((h) => h.host_code), ...cur.map((h) => h.host_code)])];
    const tg = hostTargets(codes, m.data.targets, m.data.history.slice(1));
    const k = m.overlap / m.days;
    if (isLast) {
      if (tg.divTikTok != null) { hasTT = true; tTT = Number(tg.divTikTok); }
      if (tg.divShopee != null) { hasSP = true; tSP = Number(tg.divShopee); }
      if (tg.division != null) { hasDiv = true; tDiv = tg.division; }
    }
    for (const [h, t] of Object.entries(tg.perHost)) {
      const o = tHost[h] ?? { tt: null, sp: null, total: null, exp: 0 };
      tHost[h] = isLast ? { tt: t.tiktok, sp: t.shopee, total: t.total, exp: o.exp + (t.total ?? 0) * k } : { ...o, exp: o.exp + (t.total ?? 0) * k };
    }
  }
  const targetLabel = monthLabel(last.month);
  const lintasBulan = months.length > 1;
  const ttTotal = cur.reduce((s, r) => s + n(r.tt_omzet), 0); const spTotal = cur.reduce((s, r) => s + n(r.sp_omzet), 0);
  const total = ttTotal + spTotal + n(d.unmapped.gmv);
  // Forecast = rata-rata omzet harian bulan berjalan × jumlah hari dalam bulan. Bulan yang sudah lewat = omzet akhir aktual.
  const byDate = new Map(fDaily.map((r) => [String(r.date).slice(0, 10), n(r.tiktok) + n(r.shopee)]));
  const elapsed = fUntil >= `${fMonth}-01` ? Number(fUntil.slice(8, 10)) : 0;
  const monthDone = elapsed === fDays && todayF > fEnd;
  let cum = 0; const mtd = [...Array(elapsed)].reduce((s, _, i) => s + (byDate.get(`${fMonth}-${String(i + 1).padStart(2, '0')}`) ?? 0), 0);
  const perDay = elapsed ? mtd / elapsed : 0;
  const projection = elapsed ? (monthDone ? mtd : perDay * fDays) : null;
  const forecast = [...Array(fDays)].map((_, i) => {
    const day = i + 1; const date = `${fMonth}-${String(day).padStart(2, '0')}`;
    if (day <= elapsed) cum += byDate.get(date) ?? 0;
    return {
      date,
      aktual: day <= elapsed ? cum : null,
      forecast: !monthDone && elapsed && day >= elapsed ? mtd + perDay * (day - elapsed) : null,
      target: hasDiv ? (tDiv * day) / fDays : null,
    };
  });
  const table = cur.map((r) => {
    const p = prev.find((x) => x.host_code === r.host_code);
    const omzet = n(r.tt_omzet) + n(r.sp_omzet); const po = p ? n(p.tt_omzet) + n(p.sp_omzet) : null;
    const t = tHost[r.host_code]; const target = t?.total ?? null;
    return { host: r.host_code, hostLink: qs(r.host_code), sesi: r.tt_sessions + r.sp_sessions, target, omzet, capaian: safeDiv(omzet, target),
      targetTT: t?.tt ?? null, capaianTT: safeDiv(n(r.tt_omzet), t?.tt ?? null), targetSP: t?.sp ?? null, capaianSP: safeDiv(n(r.sp_omzet), t?.sp ?? null),
      laju: safeDiv(omzet, t?.exp || null), sebelumnya: po, growth: po ? (omzet - po) / po : null, tiktok: n(r.tt_omzet), shopee: n(r.sp_omzet) };
  }).sort((a, b) => b.omzet - a.omzet);
  const below = table.filter((r) => r.laju != null && r.laju < 0.5);
  const trendSrc = months[months.length - 1].data.history;
  const trend = [...trendSrc].reverse().map((h) => ({ bulan: monthLabel(String(h.month).slice(0, 7)), tiktok: h.hosts.reduce((s, x) => s + n(x.tt_omzet), 0), shopee: h.hosts.reduce((s, x) => s + n(x.sp_omzet), 0) }));
  const top = (k: 'tiktok' | 'shopee') => [...table].sort((a, b) => b[k] - a[k]).slice(0, 5).map((r) => ({ host: r.host, omzet: r[k], porsi: safeDiv(r[k], k === 'tiktok' ? ttTotal : spTotal) }));
  return (
    <>
      <PageHead title="Performa Host" desc="Omzet live akun toko per host di rentang filter. Target = target bulanan penuh dari bulan pada tanggal akhir filter. Host ditentukan dari mapping manual, spreadsheet host, atau nama di judul live."
        f={f} source="live_sessions (akun toko) + mapping host" />
      {canEditModule(me, 'live') ? <p className="small"><Link href={`/live/pengaturan?bulan=${f.to.slice(0, 7)}`}>Atur host, target, dan kehadiran</Link></p> : null}
      {d.unmapped.sessions ? (
        <div className="notice" role="status">
          {int(d.unmapped.sessions)} sesi ({rp(d.unmapped.gmv ?? 0, true)}) belum punya host{d.unmapped.detected.length ? `, nama terdeteksi: ${d.unmapped.detected.map((x) => x.name).join(', ')}` : ''}. Omzetnya ikut di total tetapi tidak di rincian host.
        </div>
      ) : null}
      <section className="kpis">
        <Kpi lead label="Omzet live total" cur={total} f="rp" note="TikTok + Shopee" />
        <Kpi label={`Target ${targetLabel}`} cur={hasDiv ? tDiv : null} f="rp" note={!hasDiv ? 'target divisi belum diisi' : lintasBulan ? 'rentang lintas bulan: dibanding target bulan terakhir' : 'target divisi TikTok + Shopee'} />
        <Kpi label="Capaian" cur={hasDiv ? safeDiv(total, tDiv) : null} f="pct" note="omzet total ÷ target" />
        <Kpi label="Omzet TikTok" cur={ttTotal} f="rp" note={`porsi omzet ${Math.round((safeDiv(ttTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        <Kpi label="Target TikTok" cur={hasTT ? tTT : null} f="rp" note={hasTT ? `capaian ${pct(safeDiv(ttTotal, tTT) ?? 0)}` : 'belum diisi'} />
        <Kpi label="Omzet Shopee" cur={spTotal} f="rp" note={`porsi omzet ${Math.round((safeDiv(spTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        <Kpi label="Target Shopee" cur={hasSP ? tSP : null} f="rp" note={hasSP ? `capaian ${pct(safeDiv(spTotal, tSP) ?? 0)}` : 'belum diisi'} />
      </section>
      {below.length ? <div className="notice" role="status">Host di bawah 50% dari target yang semestinya sudah tercapai sampai {f.to.slice(8, 10)}/{f.to.slice(5, 7)}: {below.map((r) => `${r.host} (${Math.round((r.laju ?? 0) * 100)}%)`).join(', ')}.</div> : null}
      <section className="panel stack">
        <div className="panel-head">
          <h2>Forecast</h2>
          <p>{monthLabel(fMonth)} · {monthDone ? 'bulan selesai, angka aktual' : `${elapsed} dari ${fDays} hari, rata-rata harian × ${fDays} hari`}</p>
        </div>
        {projection != null ? (
          <div className="forecast-stats">
            <div><span>{monthDone ? 'Omzet akhir bulan' : 'Proyeksi akhir bulan'}</span><b>{rp(projection, true)}</b></div>
            <div><span>Omzet sampai {fUntil.slice(8, 10)}/{fUntil.slice(5, 7)}</span><b>{rp(mtd, true)}</b></div>
            <div><span>Target {monthLabel(fMonth)}</span><b>{hasDiv ? rp(tDiv, true) : '–'}</b></div>
            <div><span>Perkiraan capaian</span><b className={hasDiv ? ((safeDiv(projection, tDiv) ?? 0) >= 1 ? 'pos' : 'neg') : ''}>{hasDiv ? pct(safeDiv(projection, tDiv) ?? 0) : '–'}</b></div>
            {hasDiv && !monthDone ? <div><span>Butuh per hari</span><b>{fDays - elapsed > 0 ? rp(Math.max(0, tDiv - mtd) / (fDays - elapsed), true) : '–'}</b></div> : null}
          </div>
        ) : null}
        {projection != null ? (
          <TrendChart data={forecast} kind="line" height={280} series={[
            { key: 'aktual', label: 'Omzet aktual (kumulatif)', color: 'var(--s1)' },
            ...(monthDone ? [] : [{ key: 'forecast', label: 'Forecast', color: 'var(--s1)', dash: '6 4' }]),
            ...(hasDiv ? [{ key: 'target', label: 'Laju target', color: 'var(--s-other)', dash: '2 4' }] : []),
          ]} />
        ) : <div className="empty">Bulan ini belum berjalan.</div>}
      </section>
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
          { key: 'host', label: 'Host', link: 'hostLink', title: 'Klik untuk melihat daftar sesi host ini' },
          { key: 'sesi', label: 'Sesi', fmt: 'int' },
          { key: 'target', label: 'Target bulan', fmt: 'rp' },
          { key: 'omzet', label: 'Omzet', fmt: 'rp' },
          { key: 'capaian', label: 'Capaian', fmt: 'pct' },
          { key: 'sebelumnya', label: 'Periode sebelumnya', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'tiktok', label: 'Omzet TikTok', fmt: 'rp' },
          { key: 'targetTT', label: 'Target TikTok', fmt: 'rp' },
          { key: 'capaianTT', label: 'Capaian TikTok', fmt: 'pct' },
          { key: 'shopee', label: 'Omzet Shopee', fmt: 'rp' },
          { key: 'targetSP', label: 'Target Shopee', fmt: 'rp' },
          { key: 'capaianSP', label: 'Capaian Shopee', fmt: 'pct' },
        ]} />
      </section>
      {pick ? (
        <section className="panel stack" id="sesi-host">
          <div className="panel-head"><h2>Sesi {pick}</h2><p>{hostSessions.length} sesi di rentang ini (maks. 300). Klik judul untuk kurva per menit, produk, dan komentar. <Link href="/live/host">Tutup</Link></p></div>
          <DataTable rows={hostSessions} initialSort={{ key: 'start_time' }} empty="Tidak ada sesi untuk host ini di rentang terpilih." cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'start_time', label: 'Mulai', fmt: 'datetime' },
            { key: 'title', label: 'Judul', fmt: 'clip', link: 'detail' }, { key: 'duration_min', label: 'Durasi (menit)', fmt: 'int' },
            { key: 'gmv', label: 'GMV', fmt: 'rp' }, { key: 'orders', label: 'Order', fmt: 'int' }, { key: 'viewers', label: 'Penonton', fmt: 'int' },
            { key: 'peak_viewers', label: 'Puncak', fmt: 'int' }, { key: 'conversion_rate', label: 'CVR', fmt: 'pct' },
          ]} />
        </section>
      ) : null}
    </>
  );
}
