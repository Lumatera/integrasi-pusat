import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { dateTime, int, pct, rp, rp2 } from '@/lib/format';
import { parseFilters } from '@/lib/filters';
import { RULES, crmCommission } from '@/lib/crm-commission';
import { monthLabel, monthOf } from '../live/_lib/data';
import { db } from '@/lib/db';
import { linkCrmAccount, lockCrmMonth, saveCrmCheck, saveCrmTarget, unlockCrmMonth } from './actions';
import { loadCrmBanks, loadCrmMonth, type CrmBank } from './_data';


export default async function CrmKomisiPage({ searchParams }: PageProps<'/crm'>) {
  const me = await requirePage('crm', 'komisi');
  const f = parseFilters(await searchParams);
  const month = monthOf(f.to);
  let loaded: Awaited<ReturnType<typeof loadCrmMonth>>;
  try { loaded = await loadCrmMonth(month); } catch (e) { return <><PageHead title="Komisi CS" /><ErrorPanel error={e} /></>; }
  const { d, lock } = loaded;
  const c = crmCommission(d);
  const t = c.team;
  const canEdit = canEditModule(me, 'crm');
  const missing: string[] = [];
  if (!c.hasMetrics) missing.push('metrik poin, lead, dan outbound dari Wacommerce');
  if (t.target == null) missing.push('target omzet tim');
  const rows = c.rows.map((r) => ({ ...r, lolosTxt: r.lolos ? 'Lolos' : 'Belum' }));
  // Rekening penerima: halaman ini leaderOnly (leader CRM, CEO, akses penuh) sehingga nomor tampil utuh.
  const banks = await loadCrmBanks().catch(() => ({ byCs: new Map<number, CrmBank>(), leader: null }));
  const payout: { name: string; bruto: number; pph: number; bersih: number; bank: CrmBank | null }[] = [
    ...c.rows.map((r) => ({ name: r.name, bruto: r.bruto, pph: r.pph, bersih: r.bersih, bank: banks.byCs.get(r.id) ?? null })),
    { name: `${c.leader.name} (leader)`, bruto: c.leader.bruto, pph: c.leader.pph, bersih: c.leader.bersih, bank: banks.leader }];
  const noBank = payout.filter((p) => !p.bank).map((p) => p.name);
  // Akun staff divisi CRM dan daftar CS (dari metrik Wacommerce) untuk penautan portal Performa Saya
  const { data: accounts } = canEdit
    ? await db().from('admin_users').select('id, username, crm_user_id').eq('role', 'member').eq('division', 'crm').eq('division_role', 'staff').order('username')
    : { data: [] as { id: string; username: string; crm_user_id: number | null }[] };
  const csOptions = [...new Map([...d.metrics.filter((m) => m.role === 'cs' && m.name).map((m) => [m.user_id, m.name as string] as const),
    ...c.rows.map((r) => [r.id, r.name] as const)]).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const csName = new Map(csOptions);
  return (
    <>
      <PageHead title="Komisi CS" desc={`Komisi tim CRM WhatsApp Commerce ${monthLabel(month)}: komisi omzet berjenjang (syarat poin, lead baru, outbound, dan pemeriksaan), bonus conversion, dan bonus growth, dipotong PPh 21 5%.`} bare />
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span className="small muted">
          Periode <b>{monthLabel(month)}</b> (bulan dari tanggal akhir filter).{' '}
          {lock
            ? <>Terkunci oleh <b>{lock.locked_by ?? '–'}</b> pada {dateTime(lock.locked_at)}; angka memakai salinan saat dikunci.</>
            : <>Angka live: omzet dari pesanan PAID dan COD Wacommerce, metrik dari API{d.synced_at ? ` (tersinkron ${dateTime(d.synced_at)})` : ''}. Kunci periode setelah diperiksa agar angka tidak berubah lagi.</>}
        </span>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <a className="btn ghost" href={`/crm/export?bulan=${month}`} target="_blank" rel="noopener">Unduh PDF{lock ? '' : ' · draf'}</a>
          {canEdit ? (lock
            ? <ActionForm action={unlockCrmMonth} submit="Buka kunci" inline danger confirmText={`Buka kunci ${monthLabel(month)}? Angka akan kembali mengikuti data terbaru.`}><input type="hidden" name="month" value={month} /></ActionForm>
            : <ActionForm action={lockCrmMonth} submit="Kunci periode" inline confirmText={`Kunci perhitungan ${monthLabel(month)}? Angka disalin dan tidak berubah lagi sampai kunci dibuka.`}><input type="hidden" name="month" value={month} /></ActionForm>) : null}
        </div>
      </div>
      {missing.length ? <div className="notice" role="status">Data belum lengkap: {missing.join(', ')}. Angka yang bergantung pada data itu tampil 0 atau kosong.</div> : null}
      <section className="kpis">
        <Kpi lead label="Omzet tim" cur={t.omzet} prev={t.omzetPrev} f="rp" note={`${int(t.orders)} pesanan PAID + COD, tanpa ongkir`} />
        <Kpi label="Target tim" cur={t.target} f="rp" />
        <Kpi label="Capaian" cur={t.capaian} f="pct" />
        <Kpi label="Lead baru tim" cur={t.leads} f="int" note={t.totalLeads == null ? undefined : `total lead kumulatif ${int(t.totalLeads, true)}`} />
        <Kpi label="Closing unik" cur={t.closing} f="int" />
        <Kpi label="Conversion tim" cur={t.conv} f="pct" note={`pengali poin ${t.pengali}`} />
        <Kpi label="Total komisi bersih" cur={c.totalPayout} f="rp" note={`bruto ${rp(c.totalBruto, true)} − PPh 21 ${rp(c.totalPph, true)}`} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Komisi CS</h2>
          <p>Syarat lolos komisi omzet: poin ≥ {int(RULES.minPoin)}, lead baru ≥ {int(RULES.minLeads)}, outbound ≥ {int(RULES.minOutbound)}, tanpa pelanggaran dan komplain. Bonus conversion = poin × pengali conversion tim. Bonus growth 0,5% omzet bila growth ≥ 20% dan conversion tim ≥ 10%.</p>
        </div>
        <DataTable rows={rows} initialSort={{ key: 'omzet' }} cols={[
          { key: 'name', label: 'CS' },
          { key: 'orders', label: 'Pesanan', fmt: 'int' },
          { key: 'omzet', label: 'Omzet valid', fmt: 'rp' },
          { key: 'omzetPrev', label: 'Omzet bln lalu', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'poin', label: 'Poin', fmt: 'int' },
          { key: 'leads', label: 'Lead baru', fmt: 'int' },
          { key: 'outbound', label: 'Outbound', fmt: 'int' },
          { key: 'lolosTxt', label: 'Kelayakan' },
          { key: 'tarif', label: 'Tarif', fmt: 'pct' },
          { key: 'komisiOmzet', label: 'Komisi omzet', fmt: 'rp' },
          { key: 'bonusConversion', label: 'Bonus conversion', fmt: 'rp' },
          { key: 'bonusGrowth', label: 'Bonus growth', fmt: 'rp' },
          { key: 'ket', label: 'Alasan tidak lolos' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Komisi leader ({c.leader.name})</h2>
          <p>Tarif omzet tim menurut capaian target: &lt; 65% → 0; &lt; 75% → 0,5%; &lt; 85% → 0,75%; &lt; 95% → 1%; ≥ 95% → 1,5%. Bonus conversion dari rata-rata poin CS yang punya omzet ({int(Math.round(c.leader.avgPoin))}).</p>
        </div>
        <section className="kpis">
          <Kpi label="Capaian / tarif" cur={c.leader.tarif} f="pct" note={t.capaian == null ? undefined : `capaian ${pct(t.capaian)}`} />
          <Kpi label="Komisi omzet" cur={c.leader.komisiOmzet} f="rp" />
          <Kpi label="Bonus conversion" cur={c.leader.bonusConversion} f="rp" />
          <Kpi label="Bonus growth" cur={c.leader.bonusGrowth} f="rp" note={c.leader.growth == null ? undefined : `growth tim ${pct(c.leader.growth)}`} />
        </section>
      </section>
      <section className="panel">
        <div className="panel-head"><h2>PPh 21 dan komisi bersih</h2><p>Potongan 5% dari total komisi bruto setiap penerima, dibulatkan ke dua desimal. Komisi bersih ditransfer ke rekening di kolom kanan.{noBank.length ? ` Belum ada rekening: ${noBank.join(', ')}.` : ''}</p></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Penerima</th><th className="num">Komisi bruto</th><th className="num">PPh 21 (5%)</th><th className="num">Komisi bersih</th><th>Bank</th><th>Nomor rekening</th><th>Nama pemilik rekening</th></tr></thead>
            <tbody>
              {payout.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{rp2(p.bruto)}</td><td className="num">{rp2(p.pph)}</td><td className="num"><b>{rp2(p.bersih)}</b></td><td>{p.bank?.bank ?? '–'}</td><td className="mono">{p.bank?.account_no ?? <span className="muted">belum ada</span>}</td><td>{p.bank?.account_name ?? '–'}</td></tr>)}
              <tr><td><b>Total</b></td><td className="num"><b>{rp2(c.totalBruto)}</b></td><td className="num"><b>{rp2(c.totalPph)}</b></td><td className="num"><b>{rp2(c.totalPayout)}</b></td><td colSpan={3} /></tr>
            </tbody>
          </table>
        </div>
      </section>
      {canEdit && !lock ? (
        <section className="panel">
          <div className="panel-head"><h2>Pemeriksaan CS</h2></div>
          <p className="small muted" style={{ marginTop: -6, marginBottom: 14 }}>
            Centang hanya bila ada masalah bulan ini. Komisi omzet CS yang dicentang jadi 0; bonus conversion dan growth tetap dihitung.
            Catatan terlihat oleh CS di portal Performa Saya.
          </p>
          <div className="stack" style={{ gap: 10 }}>
            {c.rows.map((r) => (
              <ActionForm key={r.id} action={saveCrmCheck} submit="Simpan" inline label={`Simpan pemeriksaan ${r.name}`}>
                <input type="hidden" name="month" value={month} />
                <input type="hidden" name="user_id" value={r.id} />
                <b style={{ minWidth: 90 }}>{r.name}</b>
                <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="pelanggaran" defaultChecked={r.pelanggaran} /> Pelanggaran</label>
                <label className="row small" style={{ gap: 4 }}><input type="checkbox" name="komplain" defaultChecked={r.komplain} /> Komplain</label>
                <input name="note" defaultValue={r.catatan ?? ''} placeholder="Catatan (opsional)" aria-label={`Catatan pemeriksaan ${r.name}`} />
              </ActionForm>
            ))}
          </div>
        </section>
      ) : null}
      {canEdit && !lock ? (
        <section className="panel">
          <div className="panel-head"><h2>Target omzet tim</h2><p>Target bulanan untuk capaian dan tarif komisi leader.</p></div>
          <ActionForm action={saveCrmTarget} submit="Simpan target" inline>
            <input type="month" name="month" defaultValue={month} aria-label="Bulan" required />
            <input name="target" inputMode="numeric" defaultValue={t.target ?? ''} placeholder="Target omzet (Rp)" aria-label="Target omzet" required />
          </ActionForm>
        </section>
      ) : null}
      {canEdit ? (
        <section className="panel" id="akun-cs">
          <div className="panel-head">
            <h2>Akun CS (portal Performa Saya)</h2>
            <p>CS login dan hanya melihat performa serta perkiraan komisinya sendiri. Buat akun di Settings › Akun (peran Member, divisi CRM / Customer Care, Staff), lalu hubungkan ke CS-nya di sini.</p>
          </div>
          {(accounts ?? []).length === 0 ? <p className="small muted">Belum ada akun staff divisi CRM.</p> : (
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Akun</th><th>Terhubung ke</th><th>Portal</th><th>Ubah</th></tr></thead>
                <tbody>
                  {(accounts ?? []).map((a) => (
                    <tr key={a.id}>
                      <td><b>{a.username}</b></td>
                      <td>{a.crm_user_id == null ? <span className="muted">belum</span> : csName.get(a.crm_user_id) ?? `CS ${a.crm_user_id}`}</td>
                      <td>{a.crm_user_id == null ? '–' : <a className="small" href={`/crm/saya?sebagai=${a.crm_user_id}`}>Lihat portal</a>}</td>
                      <td>
                        <ActionForm action={linkCrmAccount} submit="Simpan" inline label={`Simpan tautan akun ${a.username}`}>
                          <input type="hidden" name="admin_id" value={a.id} />
                          <select name="crm_user_id" defaultValue={a.crm_user_id ?? ''} aria-label={`CS untuk akun ${a.username}`}>
                            <option value="">Tidak terhubung</option>
                            {csOptions.map(([id, nm]) => <option key={id} value={id}>{nm}</option>)}
                          </select>
                        </ActionForm>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </>
  );
}
