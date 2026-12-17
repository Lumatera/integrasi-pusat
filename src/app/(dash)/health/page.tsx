import { requirePage } from '@/lib/access';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateOnly, dateTime, int, statusLabel, statusTone } from '@/lib/format';

interface Extra {
  scopes: Record<string, unknown>[]; permission_errors: Record<string, unknown>[];
  reconciliation: Record<string, unknown>[]; raw: { rows_24h: number; last: string | null };
}
interface Health {
  connections: Record<string, unknown>[]; runs: Record<string, unknown>[]; failed_runs: Record<string, unknown>[];
  freshness: Record<string, string | null>; source_errors: Record<string, unknown>[]; unmapped: Record<string, unknown>[];
}

const FRESH: { key: string; label: string }[] = [
  { key: 'shop', label: 'Shop (sinkron order terakhir)' }, { key: 'shop_order_date', label: 'Shop (tanggal order terbaru)' },
  { key: 'live', label: 'Live (sesi terbaru)' }, { key: 'ads', label: 'Ads (tanggal terbaru)' }, { key: 'kol', label: 'KOL (tanggal order terbaru)' },
  { key: 'video', label: 'Video (tanggal terbaru)' }, { key: 'mart', label: 'Mart dihitung' },
];

export default async function HealthPage() {
  await requirePage('sistem', 'health');
  let d: Health; let x: Extra;
  try {
    [d, x] = await Promise.all([rpc<Health>('dash_health'), rpc<Extra>('dash_health_extra')]);
  } catch (e) { return <><PageHead title="Sync & Data Health" /><ErrorPanel error={e} /></>; }
  const recon = x.reconciliation.map((r): Record<string, unknown> => ({ ...r, diff_pct: r.diff_pct == null ? null : Number(r.diff_pct) / 100 }));
  const integrity = ['order_count_vs_source', 'mart_gmv_vs_orders', 'campaign_sum_vs_account'];
  const bad = recon.filter((r) => integrity.includes(String(r.check_name)) && Math.abs(Number(r.diff_pct ?? 1)) > 0.005);
  const conn = d.connections.map((c): Record<string, unknown> => ({ ...c, state: c.health === 'connected' ? 'connected' : c.health === 'needs_reauth' ? 'needs_reauth' : 'not_connected' }));
  return (
    <>
      <PageHead title="Sync & Data Health" desc="Status koneksi per aplikasi API, status job sinkron/normalisasi, dan kesegaran data per modul." updated={d.freshness.mart} />
      <section className="panel">
        <div className="panel-head"><h2>Koneksi</h2><p>Otorisasi ulang dan kunci rahasia diatur di Settings.</p></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Marketplace</th><th>Aplikasi</th><th>Status</th><th>Token berlaku sampai</th><th>Error terakhir</th></tr></thead>
            <tbody>
              {conn.map((c) => (
                <tr key={String(c.id)}>
                  <td>{String(c.marketplace)}</td>
                  <td>{String(c.label)}</td>
                  <td><span className={`tag ${statusTone(c.state)}`}>{statusLabel(c.state)}</span>{c.state !== 'connected' ? <> <a className="small" href="/settings?tab=koneksi">Buka Settings</a></> : null}</td>
                  <td>{dateTime(c.token_expires_at)}</td>
                  <td><span className="clip small" title={String(c.last_error ?? '')}>{String(c.last_error ?? '–')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Rekonsiliasi (14 hari)</h2>
          <p>Integritas: dashboard harus sama dengan sumbernya. Pembanding platform: selisih karena definisi berbeda ditampilkan apa adanya.</p>
        </div>
        {bad.length ? <div className="notice" role="alert">{bad.length} pemeriksaan integritas berselisih lebih dari 0,5%: {bad.map((r) => String(r.check_name)).join(', ')}. Cek baris tersebut di tabel di bawah.</div>
          : <p className="small pos" style={{ marginBottom: 8 }}>Semua pemeriksaan integritas cocok (selisih ≤ 0,5%).</p>}
        <DataTable rows={recon} initialSort={{ key: 'date' }} cols={[
          { key: 'date', label: 'Tanggal', fmt: 'date' }, { key: 'module', label: 'Modul' }, { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'check_name', label: 'Pemeriksaan' }, { key: 'dashboard_value', label: 'Dashboard', fmt: 'int' }, { key: 'platform_value', label: 'Sumber/platform', fmt: 'int' },
          { key: 'diff_pct', label: 'Selisih', fmt: 'pct' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
        ]} />
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Scope per koneksi</h2><p>Dari respons token API. Atur scope wajib di Settings.</p></div>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Aplikasi</th><th>Scope diberikan</th><th>Dicek</th></tr></thead>
              <tbody>
                {x.scopes.map((c) => {
                  const g = Array.isArray(c.granted_scopes) ? (c.granted_scopes as unknown[]).map(String) : null;
                  return (
                    <tr key={String(c.id)}>
                      <td>{String(c.label)}</td>
                      <td className="small">{g ? <span title={g.join(', ')}>{g.length} scope: {g.slice(0, 6).join(', ')}{g.length > 6 ? ', …' : ''}</span> : <span className="muted">belum tercatat</span>}</td>
                      <td className="nowrap small">{dateTime(c.scopes_checked_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Endpoint ditolak (izin/scope)</h2><p>Dari log respons API 3 hari terakhir</p></div>
          <DataTable rows={x.permission_errors} search={false} empty="Tidak ada endpoint yang ditolak karena izin." cols={[
            { key: 'label', label: 'Aplikasi' }, { key: 'endpoint', label: 'Endpoint', fmt: 'clip' }, { key: 'hits', label: 'Kali', fmt: 'int' },
            { key: 'message', label: 'Pesan', fmt: 'clip' }, { key: 'last_seen', label: 'Terakhir', fmt: 'datetime' },
          ]} />
          <p className="small muted" style={{ marginTop: 8 }}>Log respons API mentah (append-only): {int(x.raw.rows_24h)} respons dalam 24 jam, terakhir {dateTime(x.raw.last)}.</p>
        </section>
      </div>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Kesegaran data</h2></div>
          <table className="t">
            <tbody>
              {FRESH.map((x) => <tr key={x.key}><td>{x.label}</td><td className="num">{d.freshness[x.key] ? (x.key.includes('date') || ['ads', 'kol', 'video'].includes(x.key) ? dateOnly(d.freshness[x.key]) : dateTime(d.freshness[x.key])) : '–'}</td></tr>)}
            </tbody>
          </table>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Run gagal / parsial</h2></div>
          <DataTable rows={d.failed_runs} search={false} empty="Tidak ada run yang gagal." cols={[
            { key: 'started_at', label: 'Waktu', fmt: 'datetime' }, { key: 'module', label: 'Modul' }, { key: 'job', label: 'Job' },
            { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'error', label: 'Error', fmt: 'clip' },
          ]} />
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Run terakhir per job</h2><p>ops_sync_runs: setiap angka di dashboard bisa ditelusuri ke run ini</p></div>
        <DataTable rows={d.runs} cols={[
          { key: 'module', label: 'Modul' }, { key: 'job', label: 'Job' }, { key: 'source', label: 'Sumber' }, { key: 'mode', label: 'Mode' },
          { key: 'status', label: 'Status', fmt: 'tag' }, { key: 'started_at', label: 'Mulai', fmt: 'datetime' }, { key: 'finished_at', label: 'Selesai', fmt: 'datetime' },
          { key: 'rows_ok', label: 'Baris OK', fmt: 'int' }, { key: 'rows_failed', label: 'Baris gagal', fmt: 'int' }, { key: 'error', label: 'Error', fmt: 'clip' },
        ]} />
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Error dari konektor API</h2><p>Status job penarikan data per endpoint (sync_state)</p></div>
          <DataTable rows={d.source_errors} empty="Tidak ada error tercatat." cols={[
            { key: 'key', label: 'Job' }, { key: 'value', label: 'Isi', fmt: 'clip' }, { key: 'updated_at', label: 'Diubah', fmt: 'datetime' },
          ]} />
        </section>
        <section className="panel">
          <div className="panel-head"><h2>SKU belum ter-mapping</h2><p>Order 30 hari terakhir</p></div>
          <DataTable rows={d.unmapped} empty="Semua sudah ter-mapping." cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' }, { key: 'platform_sku_id', label: 'SKU ID' }, { key: 'seller_sku', label: 'Seller SKU' },
            { key: 'units', label: 'Unit', fmt: 'int' },
          ]} />
        </section>
      </div>
    </>
  );
}
