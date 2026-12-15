import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { dateTime, int, pct, rp, rp2 } from '@/lib/format';
import { parseFilters } from '@/lib/filters';
import { RULES, crmCommission } from '@/lib/crm-commission';
import { monthLabel, monthOf } from '../../live/_lib/data';
import { loadCrmBanks, loadCrmMonth, resolveCs } from '../_data';

const TIERS = [15_000_000, 40_000_000, 65_000_000, 100_000_000];
const TIER_RATE = ['1%', '1,5%', '2%', '2,5%'];
const STAGE: [string, string][] = [['new_lead', 'Lead baru'], ['hot_lead', 'Hot lead'], ['order', 'Order'], ['paid', 'Paid'], ['after_sales', 'After-sales']];

function Req({ label, cur, min }: { label: string; cur: number | null; min: number }) {
  const v = cur ?? 0; const ok = v >= min;
  return (
    <li>
      <div className="mission-bar-label"><span>{label}</span><span className={ok ? 'pos' : 'muted'}>{int(v)} / {int(min)}{ok ? ' ✓' : ` · kurang ${int(min - v)}`}</span></div>
      <div className="mission-bar"><i className={ok ? 'done' : undefined} style={{ width: `${Math.min(100, (v / min) * 100)}%` }} /></div>
    </li>
  );
}

export default async function CrmSayaPage({ searchParams }: PageProps<'/crm/saya'>) {
  const me = await requirePage('crm', 'saya');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const month = monthOf(f.to);
  const { csId, preview, canPreview } = resolveCs(me, sp);
  let loaded: Awaited<ReturnType<typeof loadCrmMonth>>;
  try { loaded = await loadCrmMonth(month); } catch (e) { return <><PageHead title="Performa Saya" /><ErrorPanel error={e} /></>; }
  const { d, lock } = loaded;
  const c = crmCommission(d);

  if (csId == null) {
    return (
      <>
        <PageHead title="Performa Saya" desc="Performa dan perkiraan komisi CS per bulan, hanya data milik CS itu sendiri." bare />
        {canPreview ? (
          <section className="panel">
            <div className="panel-head"><h2>Lihat sebagai CS</h2><p>Pratinjau tampilan portal seorang CS untuk {monthLabel(month)} (hanya baca).</p></div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {c.rows.map((r) => <Link key={r.id} className="btn ghost" href={`/crm/saya?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, sebagai: String(r.id) })}`}>{r.name}</Link>)}
            </div>
          </section>
        ) : <div className="notice" role="status">Akun kamu belum dihubungkan ke data CS di Wacommerce. Minta leader CRM menghubungkannya di halaman Komisi CS.</div>}
      </>
    );
  }

  const r = c.rows.find((x) => x.id === csId) ?? null;
  const m = d.metrics.find((x) => x.user_id === csId) ?? null;
  const name = r?.name ?? m?.name ?? `CS ${csId}`;
  const omzet = r?.omzet ?? 0;
  const next = TIERS.findIndex((t) => omzet < t);
  const t = c.team;
  // Hanya rekening milik CS ini (difilter di query, bukan di tampilan).
  const myBank = (await loadCrmBanks(csId).catch(() => null))?.byCs.get(csId) ?? null;

  return (
    <>
      <PageHead title={preview ? `Performa ${name}` : 'Performa Saya'} desc={`${name} · ${monthLabel(month)}. Omzet dari pesanan PAID dan COD yang kamu tangani (tanpa ongkir); poin, lead, dan outbound dari Wacommerce.`} bare />
      {preview ? <div className="notice" role="status">Pratinjau portal {name} (hanya baca). <Link href="/crm/saya">Pilih CS lain</Link></div> : null}
      <p className="small muted">
        {lock ? <>Periode <b>terkunci</b> {dateTime(lock.locked_at)}: angka di bawah adalah hasil final.</> : <>Angka <b>sementara</b> dan masih bisa berubah sampai periode dikunci leader{d.synced_at ? ` · data per ${dateTime(d.synced_at)}` : ''}.</>}
        {' '}Pilih &quot;Bulan lalu&quot; di filter atas untuk melihat bulan sebelumnya.
      </p>
      {!r && !m ? <div className="notice" role="status">Belum ada pesanan maupun aktivitas atas nama {name} di {monthLabel(month)}.</div> : null}

      <section className="kpis">
        <Kpi lead label="Omzet valid" cur={omzet} prev={r?.omzetPrev ?? null} f="rp" note={r ? `${int(r.orders)} pesanan · ${int(r.codOrders)} COD` : undefined} />
        <Kpi label="Poin" cur={m ? m.total_points : null} f="int" />
        <Kpi label="Lead baru" cur={m ? (m.counts?.new_lead ?? 0) : null} f="int" />
        <Kpi label="Outbound" cur={m ? m.outbound : null} f="int" />
        <Kpi label="Perkiraan komisi bersih" cur={r?.bersih ?? 0} f="rp" note={lock ? 'final' : 'sementara'} />
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Rekening penerima komisi</h2><p>Komisi bersih ditransfer ke rekening ini. Kalau ada yang salah, hubungi leader CRM.</p></div>
        {myBank
          ? <p>{myBank.bank} · <span className="mono">{myBank.account_no}</span> · a.n. {myBank.account_name}</p>
          : <p className="muted">Rekening belum terdaftar. Kirim data rekening ke leader CRM.</p>}
      </section>

      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Syarat komisi omzet</h2><p>{r?.lolos ? 'Semua syarat terpenuhi.' : 'Komisi omzet baru dibayar bila semua syarat terpenuhi.'}</p></div>
          <ul className="mission-bars">
            <Req label="Poin" cur={m?.total_points ?? null} min={RULES.minPoin} />
            <Req label="Lead baru" cur={m?.counts?.new_lead ?? null} min={RULES.minLeads} />
            <Req label="Outbound" cur={m?.outbound ?? null} min={RULES.minOutbound} />
          </ul>
          <p className="small" style={{ marginTop: 10 }}>
            Pemeriksaan leader: {r?.pelanggaran ? <span className="neg">ada pelanggaran</span> : 'tanpa pelanggaran'} · {r?.komplain ? <span className="neg">ada komplain</span> : 'tanpa komplain'}
            {r?.catatan ? <> · catatan: {r.catatan}</> : null}
          </p>
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Tarif omzet</h2><p>&lt; 15 jt → 0 · 15–40 jt → 1% · 40–65 jt → 1,5% · 65–100 jt → 2% · ≥ 100 jt → 2,5%</p></div>
          <p>Tarif sekarang: <b>{pct(r?.tarif ?? 0)}</b>{r && !r.lolos && omzet >= TIERS[0] ? ' (tertahan, syarat belum terpenuhi)' : ''}</p>
          {next >= 0
            ? <p className="small">Butuh <b>{rp(TIERS[next] - omzet)}</b> omzet lagi untuk tarif {TIER_RATE[next]}.</p>
            : <p className="small">Sudah di tarif tertinggi.</p>}
          <p className="small muted">Conversion tim {t.conv == null ? '–' : pct(t.conv)} · pengali poin {t.pengali}. Bonus growth berlaku bila omzet naik ≥ 20% dari bulan lalu dan conversion tim ≥ 10%.</p>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h2>Perkiraan komisi</h2><p>{lock ? 'Hasil final periode terkunci.' : 'Sementara; final setelah leader mengunci periode.'}</p></div>
        <div className="table-wrap">
          <table className="t">
            <tbody>
              <tr><td>Komisi omzet ({pct(r?.tarif ?? 0)} × {rp(omzet)})</td><td className="num">{rp2(r?.komisiOmzet ?? 0)}</td></tr>
              <tr><td>Bonus conversion ({int(m?.total_points ?? 0)} poin × {t.pengali})</td><td className="num">{rp2(r?.bonusConversion ?? 0)}</td></tr>
              <tr><td>Bonus growth{r?.growth != null ? ` (growth ${pct(r.growth)})` : ''}</td><td className="num">{rp2(r?.bonusGrowth ?? 0)}</td></tr>
              <tr><td><b>Komisi bruto</b></td><td className="num"><b>{rp2(r?.bruto ?? 0)}</b></td></tr>
              <tr><td>PPh 21 (5%)</td><td className="num">−{rp2(r?.pph ?? 0)}</td></tr>
              <tr><td><b>Komisi bersih</b></td><td className="num"><b>{rp2(r?.bersih ?? 0)}</b></td></tr>
            </tbody>
          </table>
        </div>
      </section>

      {m?.counts ? (
        <section className="panel">
          <div className="panel-head"><h2>Rincian aktivitas</h2><p>Jumlah per tahap pipeline dan poinnya (bobot dari Wacommerce).</p></div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Tahap</th><th className="num">Jumlah</th><th className="num">Bobot</th><th className="num">Poin</th></tr></thead>
              <tbody>
                {STAGE.map(([k, label]) => {
                  const cnt = Number(m.counts?.[k] ?? 0); const w = Number(d.team?.weights?.[k] ?? 0);
                  return <tr key={k}><td>{label}</td><td className="num">{int(cnt)}</td><td className="num">{w ? int(w) : '–'}</td><td className="num">{int(cnt * w)}</td></tr>;
                })}
                <tr><td><b>Total</b></td><td /><td /><td className="num"><b>{int(m.total_points)}</b></td></tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
