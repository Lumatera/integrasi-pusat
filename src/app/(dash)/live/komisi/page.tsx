import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { loadPayees, payeeKey, payeeLine } from '@/lib/live-payees';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { pct, rp } from '@/lib/format';
import { LEADER_RULES, SHIFT_WAJIB_DEFAULT, WORK_TYPE_LABEL, liveCommissionMonth, type WorkType } from '@/lib/live-commission';
import { loadLiveMonth, monthLabel, monthOf } from '../_lib/data';
import { parseFilters } from '@/lib/filters';

export default async function LiveKomisiPage({ searchParams }: PageProps<'/live/komisi'>) {
  const me = await requirePage('live', 'komisi');
  const mask = me.ceo || !canEditModule(me, 'live');
  const f = parseFilters(await searchParams);
  const month = monthOf(f.to);
  let d;
  let payees: Awaited<ReturnType<typeof loadPayees>>;
  try { [d, payees] = await Promise.all([loadLiveMonth(month), loadPayees()]); } catch (e) { return <><PageHead title="Komisi Live" /><ErrorPanel error={e} /></>; }
  const { c, tg, wtOf, ads, lead } = liveCommissionMonth(d);
  const s = c.summary;
  const missing: string[] = [];
  if (tg.division == null) missing.push('target divisi TikTok dan Shopee');
  if (ads?.sp_total == null) missing.push('biaya iklan Shopee');
  if (ads?.tt_total == null) missing.push('biaya iklan live TikTok');
  if (!d.attendance.length) missing.push('kehadiran host');
  const rows = c.rows.map((r) => {
    const wt = wtOf.get(r.host) as WorkType | null;
    const name = d.hosts.find((h) => h.code === r.host)?.name ?? null;
    return { ...r, nama: name, rekening: payeeLine(payees.get(payeeKey('host', r.host)), mask) ?? (r.eligible ? 'belum diisi' : null), tipe: wt ? WORK_TYPE_LABEL[wt] ?? wt : 'Belum diatur', hadirTxt: r.hadir == null ? `– / ${r.wajib}` : `${r.hadir} / ${r.wajib}`, ket: r.eligible ? null : 'Part-Time: tanpa komisi' };
  });
  return (
    <>
      <PageHead title="Komisi Live" desc={`Perhitungan komisi host dan leader live ${monthLabel(month)}. Host: dasar organik × tarif utama × pengali capaian × faktor divisi, ditambah bonus kehadiran. Leader: tarif berjenjang dari capaian divisi, dibayar dari sisa anggaran.`} bare />
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="small muted">Komisi dihitung per bulan kalender: <b>{monthLabel(month)}</b> (bulan dari tanggal akhir filter). Pakai pilihan &quot;Bulan ini&quot; atau &quot;Bulan lalu&quot; di filter atas.</span>
        <span className="row" style={{ gap: 12, alignItems: 'center' }}>
          <Link className="small" href={`/live/pengaturan?bulan=${month}`}>Atur target, kehadiran, biaya iklan, dan parameter</Link>
          <Link className="small" href={`/live/pengaturan?bulan=${month}&tab=rekening`}>Atur rekening penerima</Link>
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
        <Kpi label="Komisi host" cur={s.totalDibayar} f="rp" note={`utama ${rp(s.totalUtama, true)} · bonus ${rp(s.totalBonus, true)}`} />
        <Kpi label="Komisi leader" cur={lead.dibayar == null ? null : lead.total} f="rp" note={`${lead.rows.length} leader${lead.dipotong ? ' · dibatasi sisa anggaran' : ''}`} />
        <Kpi label="Total dibayar" cur={s.totalDibayar + lead.total} f="rp" note="host + leader" />
        <Kpi label="Sisa anggaran" cur={lead.sisaAkhir} f="rp" note="setelah host dan leader" />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Rincian komisi per host</h2>
          <p>Shift wajib per bulan: Full-Time {d.params.shift_wajib_tipe?.full_time ?? SHIFT_WAJIB_DEFAULT.full_time}, Freelance {d.params.shift_wajib_tipe?.freelance ?? SHIFT_WAJIB_DEFAULT.freelance}, Part-Time minimal {d.params.shift_wajib_tipe?.part_time ?? SHIFT_WAJIB_DEFAULT.part_time} (lebihnya dihitung lembur). Biaya iklan TikTok: {ads?.tt_total == null ? 'belum ada' : `${rp(ads.tt_total, true)} (${ads.tt_source}), dibagi menurut omzet kecuali host dengan input sendiri`} · Shopee: {ads?.sp_total == null ? 'belum ada' : `${rp(ads.sp_total, true)} (${ads.sp_source === 'manual' ? 'manual' : 'total Shopee Ads, otomatis'}), dibagi menurut omzet Shopee`}</p>
        </div>
        <DataTable rows={rows} initialSort={{ key: 'total' }} cols={[
          { key: 'host', label: 'Host' },
          { key: 'nama', label: 'Nama lengkap' },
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
          { key: 'rekening', label: 'Rekening' },
          { key: 'ket', label: 'Keterangan' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Komisi leader</h2>
          <p>
            Tiap leader menerima jumlah penuh dari kinerja divisi. Tarif dari capaian divisi: di bawah 65% = 0; di bawah 85% = 0,05%; di bawah 100% = 0,1%; mulai 100% = 0,15% dari total dasar organik.
            Bonus disiplin {pct(LEADER_RULES.bonusRate, 2)} dari dasar bila rata-rata kehadiran host Full-Time &amp; Freelance minimal {pct(LEADER_RULES.minKehadiran, 0)}
            {lead.avgHadir == null ? ' (kehadiran belum ada)' : ` (saat ini ${pct(lead.avgHadir)})`}. Dibayar dari sisa anggaran setelah komisi host; bila tidak cukup, sisa dibagi rata.
          </p>
        </div>
        <DataTable rows={lead.rows.map((r) => { const py = payees.get(payeeKey('leader', r.name)); return { ...r, tarifTxt: pct(r.tarif, 2), nama: py?.full_name ?? null, rekening: payeeLine(py, mask) ?? 'belum diisi' }; })} cols={[
          { key: 'name', label: 'Leader' },
          { key: 'nama', label: 'Nama lengkap' },
          { key: 'tarifTxt', label: 'Tarif' },
          { key: 'utama', label: 'Komisi capaian', fmt: 'rp' },
          { key: 'bonus', label: 'Bonus disiplin', fmt: 'rp' },
          { key: 'hitung', label: 'Hasil hitung', fmt: 'rp' },
          { key: 'dibayar', label: 'Dibayar', fmt: 'rp' },
          { key: 'rekening', label: 'Rekening' },
          { key: 'ket', label: 'Keterangan' },
        ]} />
      </section>
    </>
  );
}
