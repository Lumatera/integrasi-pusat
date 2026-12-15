import Link from 'next/link';
import { canViewSub, requirePage } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { TrendChart } from '@/components/charts';
import { DataTable } from '@/components/data-table';
import { Kpi } from '@/components/kpi';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, rp, safeDiv } from '@/lib/format';
import { crmCommission } from '@/lib/crm-commission';
import { monthLabel, monthOf } from '../../live/_lib/data';
import { loadCrmMonth } from '../_data';

type Agg = { gmv: number; orders: number; units: number; discount: number; buyers: number; ads_gmv: number; repeat_buyers?: number };
type Crm = {
  cur: Agg; prev: Agg;
  daily: { date: string; gmv: number; orders: number }[];
  by_kanal: { kanal: string; orders: number; gmv: number }[];
  by_source: { label: string; kanal: string; orders: number; gmv: number; discount: number; aov: number }[];
  by_payment: { method: string; orders: number; gmv: number }[];
  top_products: { name: string; qty: number; gmv: number; orders: number }[];
  synced_at: string | null;
};

export default async function CrmRingkasanPage({ searchParams }: PageProps<'/crm/ringkasan'>) {
  const me = await requirePage('crm', 'ringkasan');
  const f = parseFilters(await searchParams);
  let d: Crm;
  try {
    d = await rpc<Crm>('dash_crm', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Ringkasan CRM" f={f} /><ErrorPanel error={e} /></>;
  }
  // Ringkasan komisi tim (bulan dari tanggal akhir filter). Total komisi hanya untuk yang boleh membuka Komisi CS.
  const month = monthOf(f.to);
  const komisi = findSub('crm', 'komisi');
  const canKomisi = !!komisi && canViewSub(me, komisi.mod, komisi.sub);
  let team: ReturnType<typeof crmCommission> | null = null;
  try { team = crmCommission((await loadCrmMonth(month)).d); } catch { team = null; }
  const t = team?.team;
  const c = d.cur, p = d.prev;
  return (
    <>
      <PageHead title="Ringkasan CRM" f={f} updated={d.synced_at} source="pesanan WhatsApp Commerce (lunas), Komisi CS"
        desc="Penjualan WhatsApp Commerce dari pesanan lunas (GMV bruto, tanggal pesanan WIB), dibagi per kanal dan sumber/campaign. Data pelanggan tidak ditampilkan; pembeli hanya dihitung." />

      <section className="kpis">
        <Kpi lead label="Penjualan WA" cur={c.gmv} prev={p.gmv} f="rp" note={`${int(c.orders)} pesanan lunas`} />
        <Kpi label="Pesanan" cur={c.orders} prev={p.orders} f="int" />
        <Kpi label="Rata-rata per pesanan" cur={safeDiv(c.gmv, c.orders)} prev={safeDiv(p.gmv, p.orders)} f="rp" />
        <Kpi label="Pembeli" cur={c.buyers} prev={p.buyers} f="int" note={`${int(c.repeat_buyers ?? 0)} pernah membeli sebelumnya`} />
        <Kpi label="Dari iklan Meta (CTWA)" cur={c.ads_gmv} prev={p.ads_gmv} f="rp" note={c.gmv ? `${Math.round((c.ads_gmv / c.gmv) * 100)}% dari penjualan WA` : undefined} />
        <Kpi label="Diskon diberikan" cur={c.discount} prev={p.discount} f="rp" invert />
      </section>

      <section className="panel stack">
        <div className="panel-head"><h2>Tren penjualan harian</h2><p>Penjualan WA lunas per hari.</p></div>
        <TrendChart data={d.daily} kind="bar" format="rp" series={[{ key: 'gmv', label: 'Penjualan', color: 'var(--s1)' }]} />
      </section>

      <div className="grid-2">
        <section className="panel stack">
          <div className="panel-head"><h2>Per kanal</h2><p>Iklan Meta = label sumber &quot;Meta CTWA&quot;; campaign/promo = ada label sumber atau campaign; sisanya tanpa label.</p></div>
          <DataTable rows={d.by_kanal} search={false} label="Per kanal" initialSort={{ key: 'gmv' }} cols={[
            { key: 'kanal', label: 'Kanal' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
            { key: 'gmv', label: 'Penjualan', fmt: 'rp' },
          ]} />
          <DataTable rows={d.by_payment} search={false} label="Metode bayar" initialSort={{ key: 'gmv' }} cols={[
            { key: 'method', label: 'Metode bayar' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
            { key: 'gmv', label: 'Penjualan', fmt: 'rp' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head">
            <h2>Tim CS · {monthLabel(month)}</h2>
            <p>Dari perhitungan Komisi CS (bulan dari tanggal akhir filter). Omzet tim = pesanan PAID + COD tanpa ongkir, jadi bisa berbeda dari penjualan WA di atas.</p>
          </div>
          {t ? (
            <section className="kpis">
              <Kpi label="Omzet tim" cur={t.omzet} prev={t.omzetPrev} f="rp" note="dibanding bulan lalu" />
              <Kpi label="Capaian target" cur={t.capaian} f="pct" note={t.target == null ? 'target belum diisi' : `target ${rp(t.target, true)}`} />
              <Kpi label="Conversion tim" cur={t.conv} f="pct" note={t.leads == null ? 'metrik lead belum tersinkron' : `${int(t.closing ?? 0)} closing dari ${int(t.leads)} lead baru`} />
              {canKomisi && team ? <Kpi label="Total komisi bersih" cur={team.totalPayout} f="rp" note={`${int(team.rows.length)} CS + leader`} /> : null}
            </section>
          ) : <p className="muted small">Data komisi CS belum bisa dimuat.</p>}
          <p className="small">
            {canKomisi ? <><Link href="/crm">Buka Komisi CS</Link> · </> : null}
            <Link href="/crm/saya">Performa Saya</Link> · <Link href="/happiness">Customer Happiness</Link>
          </p>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel stack">
          <div className="panel-head"><h2>Per sumber / campaign</h2><p>Label sumber dari Wacommerce (iklan CTWA, kartu, promo); bila kosong memakai nama campaign.</p></div>
          <DataTable rows={d.by_source} csv="crm-per-sumber" label="Per sumber" initialSort={{ key: 'gmv' }} cols={[
            { key: 'label', label: 'Sumber / campaign', fmt: 'clip' },
            { key: 'kanal', label: 'Kanal' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
            { key: 'gmv', label: 'Penjualan', fmt: 'rp' },
            { key: 'aov', label: 'Rata-rata', fmt: 'rp' },
            { key: 'discount', label: 'Diskon', fmt: 'rp' },
          ]} />
        </section>
        <section className="panel stack">
          <div className="panel-head"><h2>Produk terlaris di WA</h2><p>Per nama produk di pesanan lunas.</p></div>
          <DataTable rows={d.top_products} csv="crm-produk" label="Produk terlaris" initialSort={{ key: 'gmv' }} cols={[
            { key: 'name', label: 'Produk', fmt: 'clip' },
            { key: 'qty', label: 'Unit', fmt: 'int' },
            { key: 'orders', label: 'Pesanan', fmt: 'int' },
            { key: 'gmv', label: 'Penjualan', fmt: 'rp' },
          ]} />
        </section>
      </div>
    </>
  );
}
