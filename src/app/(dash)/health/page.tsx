import { requireSession } from '@/lib/auth';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateTime } from '@/lib/format';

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
  await requireSession();
  let d: Health;
  try { d = await rpc<Health>('dash_health'); } catch (e) { return <><PageHead title="Sync & Data Health" /><ErrorPanel error={e} /></>; }
  const conn = d.connections.map((c): Record<string, unknown> => ({ ...c, state: c.health === 'connected' ? 'connected' : c.health === 'needs_reauth' ? 'needs_reauth' : 'not_connected' }));
  return (
    <>
      <PageHead title="Sync & Data Health" desc="Status koneksi per aplikasi API, status job sinkron/normalisasi, dan kesegaran data per modul." updated={d.freshness.mart} />
      <section className="panel">
        <div className="panel-head"><h2>Koneksi</h2><p>Otorisasi ulang dilakukan dari dashboard lama (menu Pengaturan → Koneksi) sampai alur OAuth dipindah.</p></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Marketplace</th><th>Aplikasi</th><th>Status</th><th>Token berlaku sampai</th><th>Error terakhir</th></tr></thead>
            <tbody>
              {conn.map((c) => (
                <tr key={String(c.id)}>
                  <td>{String(c.marketplace)}</td>
                  <td>{String(c.label)}</td>
                  <td><span className={`tag ${c.state === 'connected' ? 'ok' : 'bad'}`}>{String(c.state)}</span></td>
                  <td>{dateTime(c.token_expires_at)}</td>
                  <td><span className="clip small" title={String(c.last_error ?? '')}>{String(c.last_error ?? '–')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head"><h2>Kesegaran data</h2></div>
          <table className="t">
            <tbody>
              {FRESH.map((x) => <tr key={x.key}><td>{x.label}</td><td className="num">{d.freshness[x.key] ? (x.key.includes('date') || ['ads', 'kol', 'video'].includes(x.key) ? String(d.freshness[x.key]) : dateTime(d.freshness[x.key])) : '–'}</td></tr>)}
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
