import { requirePage } from '@/lib/access';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateTime, statusLabel } from '@/lib/format';
import { resolveAlert } from './actions';
import { DecisionForm, OutcomeForm } from './forms';

const RULES: { rule: string; desc: (t: Record<string, number>) => string; sev: string }[] = [
  { rule: 'gmv_drop', sev: 'high', desc: (t) => `GMV harian turun > ${t.gmv_drop_pct}% vs rata-rata 7 hari` },
  { rule: 'roas_low', sev: 'high', desc: (t) => `ROAS < ${t.roas_min} selama ${t.roas_days} hari berturut` },
  { rule: 'spend_jump', sev: 'medium', desc: (t) => `Spend ads naik > ${t.spend_jump_pct}% tanpa kenaikan GMV` },
  { rule: 'sync_failed', sev: 'high', desc: () => 'Job sinkron/normalisasi gagal 2x berturut' },
  { rule: 'needs_reauth', sev: 'high', desc: () => 'Token koneksi expired atau perlu otorisasi ulang' },
  { rule: 'stale_data', sev: 'medium', desc: (t) => `Data modul belum update > ${t.stale_hours} jam` },
  { rule: 'margin_low', sev: 'medium', desc: (t) => `Margin produk < ${t.margin_min_pct}% (7 hari terakhir)` },
  { rule: 'stock_low', sev: 'medium', desc: (t) => `Stok SKU tunggal aktif < ${t.stock_min} unit` },
  { rule: 'unmapped_items', sev: 'medium', desc: () => 'Ada item order yang SKU-nya belum ter-mapping' },
];

export default async function DecisionsPage() {
  await requirePage('sistem', 'decisions');
  const sb = db();
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const [{ data: alerts }, { data: log }, { data: th }] = await Promise.all([
      sb.from('ops_alerts').select('id, module, rule, severity, title, metric_value, created_at, link').is('resolved_at', null).order('created_at', { ascending: false }).limit(300),
      sb.from('ops_decision_log').select('*').order('created_at', { ascending: false }).limit(200),
      sb.from('ops_settings').select('value').eq('key', 'alert_thresholds').maybeSingle(),
    ]);
    const t = (th?.value ?? {}) as Record<string, number>;
    const sevRank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    const open = (alerts ?? []).sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));
    const counts = open.reduce<Record<string, number>>((m, a) => ({ ...m, [a.rule]: (m[a.rule] ?? 0) + 1 }), {});
    return (
      <>
        <PageHead title="Decision Center" desc="Alert dari rules engine (dievaluasi tiap 30 menit), keputusan yang diambil, dan outcome-nya." />
        <div className="grid grid-main">
          <section className="panel">
            <div className="panel-head"><h2>Alert aktif ({open.length})</h2><p>Alert tertutup otomatis saat kondisinya hilang</p></div>
            {open.length ? (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Severity</th><th>Modul</th><th>Alert</th><th>Muncul</th><th><span className="sr-only">Aksi</span></th></tr></thead>
                  <tbody>
                    {open.map((a) => (
                      <tr key={a.id}>
                        <td className={`sev-${a.severity}`}><b>{statusLabel(a.severity)}</b></td>
                        <td>{a.module}</td>
                        <td>{a.link ? <a href={a.link}>{a.title}</a> : a.title}</td>
                        <td className="nowrap small">{dateTime(a.created_at)}</td>
                        <td><form action={resolveAlert}><input type="hidden" name="id" value={a.id} /><button className="btn ghost" type="submit" aria-label={`Tandai selesai: ${a.title}`}>Tandai selesai</button></form></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">Tidak ada alert aktif.</div>}
          </section>
          <section className="panel stack">
            <h2>Catat keputusan</h2>
            <DecisionForm />
            <h2 style={{ marginTop: 12 }}>Rules & threshold</h2>
            <table className="t">
              <tbody>
                {RULES.map((r) => (
                  <tr key={r.rule}><td className={`sev-${r.sev}`}>{statusLabel(r.sev)}</td><td>{r.desc(t)}</td><td className="num">{counts[r.rule] ?? 0}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="small muted">Threshold diubah di Settings.</p>
          </section>
        </div>
        <section className="panel">
          <div className="panel-head"><h2>Log keputusan</h2><p>Isi outcome saat review mingguan</p></div>
          {log?.length ? (
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Waktu</th><th>Modul</th><th>Konteks</th><th>Keputusan</th><th>Metrik sebelum</th><th>Outcome</th></tr></thead>
                <tbody>
                  {log.map((l) => (
                    <tr key={l.id}>
                      <td className="nowrap small">{dateTime(l.created_at)}</td>
                      <td>{l.module}</td>
                      <td>{l.context ?? '–'}</td>
                      <td>{l.decision}</td>
                      <td className="small">{l.metric_before?.catatan ?? '–'}</td>
                      <td>{l.outcome ? <>{l.outcome}<div className="small muted">{l.metric_after?.catatan ?? ''}</div></> : <OutcomeForm id={l.id} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">Belum ada keputusan tercatat.</div>}
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Decision Center" /><ErrorPanel error={e} /></>;
  }
}
