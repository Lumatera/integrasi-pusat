import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { seesMoney } from '@/lib/visibility';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { Kpi } from '@/components/kpi';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, platformLabel, rp } from '@/lib/format';

type Gudang = {
  summary: {
    single_active: number; single_tracked: number; single_untracked: number; bundle_active: number;
    stock_units: number; stock_value: number; out_of_stock: number; low_alerts: number; no_hpp: number;
  };
  cur: { units_out: number; unmapped_items: number; unmapped_orders: number };
  prev: { units_out: number };
  daily: { date: string; keluar: number; kembali: number; masuk: number; koreksi_kurang: number }[];
  top: { sku_code: string; name: string; brand: string | null; qty: number; hpp_value: number; stock: number | null; days_left: number | null }[];
  running_out: { sku_code: string; name: string; stock: number; per_day: number; days_left: number }[];
  low: { title: string; severity: string; remaining: number | null; since: string }[];
  unmapped: { platform: string; code: string; name: string; items: number; qty: number }[];
  computed_at: string;
};

export default async function GudangPage({ searchParams }: PageProps<'/gudang'>) {
  const me = await requirePage('gudang', 'ringkasan');
  const money = seesMoney(me);   // staff: tanpa nilai HPP
  const f = parseFilters(await searchParams);
  let d: Gudang;
  try {
    d = await rpc<Gudang>('dash_gudang', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Ringkasan Gudang" f={f} /><ErrorPanel error={e} /></>;
  }
  const s = d.summary;
  const top = money ? d.top : d.top.map(({ hpp_value: _h, ...r }) => r);
  const unmapped = d.unmapped.map((r) => ({ ...r, platform: platformLabel(r.platform) }));
  return (
    <>
      <PageHead title="Ringkasan Gudang" f={f} updated={d.computed_at} source="sku_single, log stok, pergerakan stok dari pesanan, alert stok menipis"
        desc="Posisi stok, nilai stok, dan pergerakan barang. Posisi stok selalu kondisi saat ini; unit keluar, SKU terlaris, dan pesanan belum terpetakan mengikuti filter tanggal & platform." />

      <section className="kpis">
        {money ? <Kpi lead label="Nilai stok (HPP)" cur={s.stock_value} f="rp" note={`${int(s.stock_units)} unit tersedia di ${int(s.single_tracked)} SKU yang dilacak`} />
          : <Kpi lead label="Unit stok tersedia" cur={s.stock_units} f="int" note={`di ${int(s.single_tracked)} SKU yang dilacak`} />}
        <Kpi label="Unit keluar dari pesanan" cur={d.cur.units_out} prev={d.prev.units_out} f="int" note="dibanding periode sebelumnya" />
        <Kpi label="Stok menipis" cur={s.low_alerts} f="int" invert note="alert stok menipis yang masih terbuka" />
        <Kpi label="Stok habis" cur={s.out_of_stock} f="int" invert note="SKU aktif & dilacak dengan stok tersedia 0" />
        <Kpi label="SKU tunggal aktif" cur={s.single_active} f="int" note={`${int(s.single_untracked)} belum dilacak stoknya · ${int(s.no_hpp)} tanpa HPP`} />
        <Kpi label="Bundling aktif" cur={s.bundle_active} f="int" />
        <Kpi label="Item belum terpetakan" cur={d.cur.unmapped_items} f="int" invert note={`${int(d.cur.unmapped_orders)} pesanan di rentang ini`} />
      </section>

      <section className="panel stack">
        <div className="panel-head"><h2>Pergerakan stok harian</h2><p>Dari log stok semua platform: keluar karena pesanan, kembali karena batal, serta masuk/kurang dari CSV, sinkron sheet, atau ubah manual.</p></div>
        <TrendChart data={d.daily} kind="bar" format="int" series={[
          { key: 'keluar', label: 'Keluar (pesanan)', color: 'var(--s1)' },
          { key: 'kembali', label: 'Kembali (batal)', color: 'var(--s2)' },
          { key: 'masuk', label: 'Masuk / koreksi +', color: 'var(--s3)' },
          { key: 'koreksi_kurang', label: 'Koreksi −', color: 'var(--s4)' },
        ]} />
      </section>

      <div className="grid-2">
        <section className="panel stack">
          <div className="panel-head"><h2>SKU terlaris</h2><p>Unit keluar per SKU tunggal di rentang ini (bundling sudah dipecah ke komponennya). Perkiraan habis memakai rata-rata 30 hari terakhir.</p></div>
          <DataTable rows={top} csv="gudang-terlaris" label="SKU terlaris" initialSort={{ key: 'qty' }} cols={[
            { key: 'sku_code', label: 'SKU' },
            { key: 'name', label: 'Nama', fmt: 'clip' },
            { key: 'qty', label: 'Unit keluar', fmt: 'int' },
            ...(money ? [{ key: 'hpp_value', label: 'Nilai HPP', fmt: 'rp' as const }] : []),
            { key: 'stock', label: 'Stok', fmt: 'int' },
            { key: 'days_left', label: 'Habis (hari)', fmt: 'int' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Paling cepat habis</h2><p>SKU aktif yang dilacak, diurutkan dari sisa hari tersingkat (stok ÷ rata-rata keluar per hari, 30 hari terakhir).</p></div>
          <DataTable rows={d.running_out} csv="gudang-hampir-habis" label="Paling cepat habis" cols={[
            { key: 'sku_code', label: 'SKU' },
            { key: 'name', label: 'Nama', fmt: 'clip' },
            { key: 'stock', label: 'Stok', fmt: 'int' },
            { key: 'per_day', label: 'Keluar/hari', fmt: 'int' },
            { key: 'days_left', label: 'Sisa hari', fmt: 'int' },
          ]} empty="Tidak ada SKU yang bergerak 30 hari terakhir." />
        </section>
      </div>

      <div className="grid-2">
        <section className="panel stack">
          <div className="panel-head"><h2>Alert stok menipis</h2><p>{int(d.low.length)} alert terbuka. Tutup otomatis saat stok diisi lagi.</p></div>
          <DataTable rows={d.low} label="Alert stok menipis" cols={[
            { key: 'title', label: 'Alert', fmt: 'clip' },
            { key: 'remaining', label: 'Sisa', fmt: 'int' },
            { key: 'severity', label: 'Tingkat', fmt: 'tag' },
            { key: 'since', label: 'Sejak', fmt: 'datetime' },
          ]} empty="Tidak ada stok yang menipis." />
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Pesanan belum terpetakan</h2><p>Kode marketplace yang belum punya SKU, jadi HPP dan stoknya belum terhitung. Petakan di <Link href="/sku?tab=mapping">SKU &amp; Bundling → Mapping</Link>.</p></div>
          <DataTable rows={unmapped} csv="gudang-belum-terpetakan" label="Belum terpetakan" initialSort={{ key: 'qty' }} cols={[
            { key: 'platform', label: 'Platform' },
            { key: 'code', label: 'Kode' },
            { key: 'name', label: 'Nama produk', fmt: 'clip' },
            { key: 'items', label: 'Item', fmt: 'int' },
            { key: 'qty', label: 'Unit', fmt: 'int' },
          ]} empty="Semua item pesanan di rentang ini sudah terpetakan." />
        </section>
      </div>
      {money ? <p className="muted small">Nilai stok = stok tersedia (stok − teralokasi) × HPP, hanya SKU aktif yang dilacak; total {rp(s.stock_value)}.</p> : null}
    </>
  );
}
