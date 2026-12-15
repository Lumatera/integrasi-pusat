import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { pct, rp } from '@/lib/format';
import { SHIFT_WAJIB_DEFAULT, WORK_TYPE_LABEL, liveCommissionMonth, type WorkType } from '@/lib/live-commission';
import { loadLiveMonth, monthLabel, monthOf } from '../_lib/data';
import { parseFilters } from '@/lib/filters';

export default async function LiveKomisiPage({ searchParams }: PageProps<'/live/komisi'>) {
  await requirePage('live', 'komisi');
  const f = parseFilters(await searchParams);
  const month = monthOf(f.to);
  let d;
  try { d = await loadLiveMonth(month); } catch (e) { return <><PageHead title="Komisi Live" /><ErrorPanel error={e} /></>; }
  const { c, tg, wtOf, ads } = liveCommissionMonth(d);
  const s = c.summary;
  const missing: string[] = [];
  if (tg.division == null) missing.push('target divisi TikTok dan Shopee');
  if (ads?.sp_total == null) missing.push('biaya iklan Shopee');
  if (ads?.tt_total == null) missing.push('biaya iklan live TikTok');
  if (!d.attendance.length) missing.push('kehadiran host');
  const rows = c.rows.map((r) => {
    const wt = wtOf.get(r.host) as WorkType | null;
    return { ...r, tipe: wt ? WORK_TYPE_LABEL[wt] ?? wt : 'Belum diatur', hadirTxt: r.hadir == null ? `– / ${r.wajib}` : `${r.hadir} / ${r.wajib}`, ket: r.eligible ? null : 'Part-Time: tanpa komisi' };
  });
  return (
    <>
      <PageHead title="Komisi Live" desc={`Perhitungan komisi host live ${monthLabel(month)}, alur brief v5: dasar organik × tarif utama × pengali capaian × faktor divisi, ditambah bonus kehadiran.`} bare />
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="small muted">Komisi dihitung per bulan kalender: <b>{monthLabel(month)}</b> (bulan dari tanggal akhir filter). Pakai pilihan &quot;Bulan ini&quot; atau &quot;Bulan lalu&quot; di filter atas.</span>
        <span className="row" style={{ gap: 12, alignItems: 'center' }}>
          <Link className="small" href={`/live/pengaturan?bulan=${month}`}>Atur target, kehadiran, biaya iklan, dan parameter</Link>
          <a className="btn ghost" href={`/live/komisi/export?bulan=${month}`} target="_blank" rel="noopener">Unduh PDF · draf</a>
        </span>
      </div>
      {missing.length ? <div className="notice" role="status">Data belum lengkap: {missing.join(', ')}. Komisi yang bergantung pada data itu tampil kosong, bukan 0.</div> : null}
      <section className="kpis">
        <Kpi lead label="Total omzet live" cur={c.rows.reduce((t, r) => t + r.totalOmzet, 0)} f="rp" note="TikTok + Shopee, semua host" />
        <Kpi label="Total dasar organik" cur={s.totalDasar} f="rp" />
        <Kpi label="Target divisi" cur={s.targetDivisi} f="rp" />
        <Kpi label="Capaian divisi" cur={s.capDiv} f="pct" note={s.faktor == null ? undefined : `faktor divisi ${s.faktor}`} />
        <Kpi label="Anggaran maksimal" cur={s.anggaran} f="rp" note={`${pct(d.params.plafon_total)} dari dasar`} />
        <Kpi label="Total dibayar" cur={s.totalDibayar} f="rp" note={`utama ${rp(s.totalUtama, true)} · bonus ${rp(s.totalBonus, true)}`} />
        <Kpi label="Sisa anggaran" cur={s.sisa} f="rp" />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Rincian komisi per host</h2>
          <p>Shift wajib per bulan: Full-Time {d.params.shift_wajib_tipe?.full_time ?? SHIFT_WAJIB_DEFAULT.full_time}, Freelance {d.params.shift_wajib_tipe?.freelance ?? SHIFT_WAJIB_DEFAULT.freelance}, Part-Time minimal {d.params.shift_wajib_tipe?.part_time ?? SHIFT_WAJIB_DEFAULT.part_time} (lebihnya dihitung lembur). Biaya iklan TikTok: {ads?.tt_total == null ? 'belum ada' : `${rp(ads.tt_total, true)} (${ads.tt_source}), dibagi menurut omzet kecuali host dengan input sendiri`} · Shopee: {ads?.sp_total == null ? 'belum ada' : `${rp(ads.sp_total, true)} (${ads.sp_source === 'manual' ? 'manual' : 'total Shopee Ads, otomatis'}), dibagi menurut omzet Shopee`}</p>
        </div>
        <DataTable rows={rows} initialSort={{ key: 'total' }} cols={[
          { key: 'host', label: 'Host' },
          { key: 'tipe', label: 'Tipe' },
          { key: 'ttOmzet', label: 'Omzet TikTok', fmt: 'rp' },
          { key: 'ttBiaya', label: 'Iklan TikTok', fmt: 'rp' },
          { key: 'spOmzet', label: 'Omzet Shopee', fmt: 'rp' },
          { key: 'spAds', label: 'Iklan Shopee', fmt: 'rp' },
          { key: 'totalOmzet', label: 'Omzet total', fmt: 'rp' },
          { key: 'dasar', label: 'Dasar organik', fmt: 'rp' },
          { key: 'target', label: 'Target host', fmt: 'rp' },
          { key: 'capaian', label: 'Capaian', fmt: 'pct' },
          { key: 'pengali', label: 'Pengali', fmt: 'ratio' },
          { key: 'hadirTxt', label: 'Hadir / wajib' },
          { key: 'lembur', label: 'Lembur (Part-Time)', fmt: 'int' },
          { key: 'komisiUtama', label: 'Komisi utama', fmt: 'rp' },
          { key: 'bonus', label: 'Bonus hadir', fmt: 'rp' },
          { key: 'total', label: 'Total', fmt: 'rp' },
          { key: 'ket', label: 'Keterangan' },
        ]} />
      </section>
    </>
  );
}
