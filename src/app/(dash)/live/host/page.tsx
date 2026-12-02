import Link from 'next/link';
import { requirePage, canEditModule } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { todayWib } from '@/lib/filters';
import { int, rp, safeDiv } from '@/lib/format';
import { hostTargets, organic } from '@/lib/live-commission';
import { loadLiveMonth, monthLabel, parseMonth } from '../_lib/data';
import { MonthPicker } from '../_lib/month-picker';

export default async function LiveHostPage({ searchParams }: PageProps<'/live/host'>) {
  const me = await requirePage('live', 'host');
  const month = parseMonth((await searchParams).bulan);
  let d;
  try { d = await loadLiveMonth(month); } catch (e) { return <><PageHead title="Performa Host" /><ErrorPanel error={e} /></>; }
  const [cur, prev] = [d.history[0], d.history[1]];
  const rows = organic(cur);
  const prevRows = prev ? organic(prev) : [];
  const hostCodes = rows.map((r) => r.host);
  const tg = hostTargets(hostCodes, d.targets, d.history.slice(1));
  const ttTotal = rows.reduce((s, r) => s + r.ttOmzet, 0); const spTotal = rows.reduce((s, r) => s + r.spOmzet, 0);
  const total = ttTotal + spTotal + Number(d.unmapped.gmv ?? 0);
  // Proyeksi: omzet sejauh ini / hari berjalan × jumlah hari bulan (bulan lalu = angka akhir)
  const today = todayWib();
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const isCurrent = today.slice(0, 7) === month;
  const elapsed = isCurrent ? Number(today.slice(8, 10)) : daysInMonth;
  const projection = isCurrent && elapsed > 0 ? (total / elapsed) * daysInMonth : total;
  const table = rows.map((r) => {
    const p = prevRows.find((x) => x.host === r.host);
    const t = tg.perHost[r.host];
    return { host: r.host, sesi: r.sessions, target: t?.total ?? null, omzet: r.totalOmzet, capaian: safeDiv(r.totalOmzet, t?.total), bulan_lalu: p?.totalOmzet ?? null,
      growth: p && p.totalOmzet ? (r.totalOmzet - p.totalOmzet) / p.totalOmzet : null, tiktok: r.ttOmzet, shopee: r.spOmzet };
  }).sort((a, b) => b.omzet - a.omzet);
  const below = table.filter((r) => r.capaian != null && r.capaian < 0.5);
  const trend = [...d.history].reverse().map((h) => ({ bulan: monthLabel(String(h.month).slice(0, 7)), tiktok: h.hosts.reduce((s, x) => s + Number(x.tt_omzet ?? 0), 0), shopee: h.hosts.reduce((s, x) => s + Number(x.sp_omzet ?? 0), 0) }));
  const top = (k: 'tiktok' | 'shopee') => [...table].sort((a, b) => b[k] - a[k]).slice(0, 5).map((r) => ({ host: r.host, omzet: r[k], porsi: safeDiv(r[k], k === 'tiktok' ? ttTotal : spTotal) }));
  return (
    <>
      <PageHead title="Performa Host" desc={`Omzet live akun toko per host, ${monthLabel(month)}. Host ditentukan dari mapping manual, spreadsheet host, atau nama di judul live.`} bare />
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <MonthPicker month={month} path="/live/host" />
        {canEditModule(me, 'live') ? <Link className="small" href={`/live/pengaturan?bulan=${month}`}>Atur host, target, dan kehadiran</Link> : null}
      </div>
      {d.unmapped.sessions ? (
        <div className="notice" role="status">
          {int(d.unmapped.sessions)} sesi ({rp(d.unmapped.gmv ?? 0, true)}) belum punya host
          {d.unmapped.detected.length ? `, nama terdeteksi: ${d.unmapped.detected.map((x) => x.name).join(', ')}` : ''}. Omzetnya ikut di total tetapi tidak di rincian host.
        </div>
      ) : null}
      <section className="kpis">
        <Kpi lead label="Omzet live total" cur={total} f="rp" note="TikTok + Shopee" />
        <Kpi label="Target divisi" cur={tg.division} f="rp" />
        <Kpi label="Capaian" cur={safeDiv(total, tg.division)} f="pct" />
        <Kpi label="Omzet TikTok" cur={ttTotal} f="rp" note={`${tg.divTikTok ? `target ${rp(tg.divTikTok, true)} · ` : ''}porsi ${Math.round((safeDiv(ttTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        <Kpi label="Omzet Shopee" cur={spTotal} f="rp" note={`${tg.divShopee ? `target ${rp(tg.divShopee, true)} · ` : ''}porsi ${Math.round((safeDiv(spTotal, ttTotal + spTotal) ?? 0) * 100)}%`} />
        <Kpi label={isCurrent ? 'Proyeksi akhir bulan' : 'Omzet akhir bulan'} cur={projection} f="rp" note={isCurrent ? `${elapsed} dari ${daysInMonth} hari` : undefined} />
      </section>
      {below.length ? <div className="notice" role="status">Host di bawah 50% target: {below.map((r) => `${r.host} (${Math.round((r.capaian ?? 0) * 100)}%)`).join(', ')}.</div> : null}
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Tren omzet 3 bulan</h2><p>Omzet host terpetakan per bulan</p></div>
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
        <div className="panel-head"><h2>Rincian host</h2><p>{table.length} host · target = manual atau dibagi dari target divisi menurut histori 3 bulan</p></div>
        <DataTable rows={table} initialSort={{ key: 'omzet' }} cols={[
          { key: 'host', label: 'Host' },
          { key: 'sesi', label: 'Sesi', fmt: 'int' },
          { key: 'target', label: 'Target', fmt: 'rp' },
          { key: 'omzet', label: 'Omzet', fmt: 'rp' },
          { key: 'capaian', label: 'Capaian', fmt: 'pct' },
          { key: 'bulan_lalu', label: 'Bulan lalu', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'tiktok', label: 'Omzet TikTok', fmt: 'rp' },
          { key: 'shopee', label: 'Omzet Shopee', fmt: 'rp' },
        ]} />
      </section>
    </>
  );
}
