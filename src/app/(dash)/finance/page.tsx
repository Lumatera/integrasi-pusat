import { requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { dateOnly, dateTime, int, rp } from '@/lib/format';

type Agg = Record<string, number> | null;
interface Unsettled {
  orders: number | null; est_revenue: number | null; est_fee: number | null; est_settlement: number | null;
  snapshot_at: string | null; by_reason: { reason: string; orders: number }[]; sampled_orders: number;
}
interface Fin {
  cur: Agg; prev: Agg; daily: Record<string, unknown>[]; statements: Record<string, unknown>[]; withdrawals: Record<string, unknown>[];
  unsettled: Unsettled; history_from: string | null; computed_at: string | null;
}

const REASON: Record<string, string> = {
  WAITING_FOR_PACKAGE_DELIVERY: 'Menunggu paket diterima',
  NEGATIVE_SETTLEMENT_AMOUNT: 'Nilai settlement negatif',
  'WAITING_FOR_COMPLETED_REFUND/RETURN': 'Menunggu refund/retur selesai',
};

export default async function FinancePage({ searchParams }: PageProps<'/finance'>) {
  await requirePage('marketplace', 'finance');
  const f = parseFilters(await searchParams);
  let d: Fin;
  try {
    d = await rpc<Fin>('dash_finance', { p_from: f.from, p_to: f.to });
  } catch (e) {
    return <><PageHead title="Keuangan TikTok Shop" f={f} /><ErrorPanel error={e} /></>;
  }
  const c = d.cur ?? {}; const p = d.prev ?? {}; const u = d.unsettled;
  const reasons = (u.by_reason ?? []).map((r) => ({ reason: REASON[r.reason] ?? r.reason, orders: r.orders }));
  return (
    <>
      <PageHead title="Keuangan TikTok Shop"
        desc={`Settlement dan penarikan dana menurut tanggal pembayaran (WIB). Riwayat settlement tersedia sejak ${dateOnly(d.history_from)}. Filter platform tidak berlaku di halaman ini.`}
        f={f} updated={d.computed_at} source="tiktok finance statements · withdrawals · orders/unsettled → fin_tiktok_*" />
      <section className="kpis">
        <Kpi lead label="Settlement diterima" cur={c.settlement} prev={p.settlement} f="rp" />
        <Kpi label="Penjualan (revenue)" cur={c.revenue} prev={p.revenue} f="rp" />
        <Kpi label="Fee platform" cur={c.fee} prev={p.fee} f="rp" />
        <Kpi label="Penyesuaian" cur={c.adjustment} prev={p.adjustment} f="rp" />
        <Kpi label="Ditarik ke rekening" cur={c.withdrawn} prev={p.withdrawn} f="rp" note={`${int(c.withdrawals ?? 0)} kali penarikan`} />
        <Kpi label="Settlement" cur={c.statements} prev={p.statements} f="int" note="jumlah pembayaran" />
      </section>
      <div className="grid grid-main">
        <section className="panel">
          <div className="panel-head"><h2>Settlement per hari</h2></div>
          <TrendChart data={d.daily} kind="bar" series={[
            { key: 'settlement', label: 'Settlement', color: 'var(--s1)' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head">
            <h2>Pesanan belum settle</h2>
            <p>Posisi terakhir {dateTime(u.snapshot_at)}, tidak mengikuti rentang tanggal.</p>
          </div>
          <div className="kpis" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="kpi"><span className="label">Pesanan</span><span className="value">{int(u.orders ?? 0)}</span></div>
            <div className="kpi"><span className="label">Estimasi settlement</span><span className="value">{rp(u.est_settlement ?? 0, true)}</span>
              <span className="sub">revenue {rp(u.est_revenue ?? 0, true)} · fee {rp(u.est_fee ?? 0, true)}</span></div>
          </div>
          <h3>Alasan belum settle</h3>
          <DataTable search={false} rows={reasons} cols={[
            { key: 'reason', label: 'Alasan' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
          ]} />
          <p className="small muted">Rincian alasan dari {int(u.sampled_orders)} pesanan terbaru yang tersimpan.</p>
        </section>
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Settlement per pembayaran</h2><p>Maksimal 300 terbaru di rentang ini</p></div>
        <DataTable rows={d.statements} initialSort={{ key: 'payment_time' }} cols={[
          { key: 'payment_time', label: 'Waktu bayar', fmt: 'datetime' },
          { key: 'revenue', label: 'Penjualan', fmt: 'rp' },
          { key: 'fee', label: 'Fee', fmt: 'rp' },
          { key: 'adjustment', label: 'Penyesuaian', fmt: 'rp' },
          { key: 'shipping_cost', label: 'Ongkir', fmt: 'rp' },
          { key: 'settlement', label: 'Settlement', fmt: 'rp' },
          { key: 'status', label: 'Status', fmt: 'tag' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Penarikan dana</h2></div>
        <DataTable search={false} rows={d.withdrawals} initialSort={{ key: 'create_time' }} cols={[
          { key: 'create_time', label: 'Waktu', fmt: 'datetime' },
          { key: 'amount', label: 'Jumlah', fmt: 'rp' },
          { key: 'status', label: 'Status', fmt: 'tag' },
        ]} />
      </section>
    </>
  );
}
