import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { DataTable } from '@/components/data-table';
import { Kpi } from '@/components/kpi';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { int, num, rp } from '@/lib/format';
import { DIVISI, KIND, divisiLabel, mpPlatform } from './_lib';

type MpPromo = { platform: string; kind: string; promo_id: string; name: string | null; start_at: string; end_at: string; status: string | null; detail: string | null; division: string; state: string };
type WaPromo = { name: string; orders: number; total: number; discount: number; first_at: string; last_at: string };
type Promo = { marketplace: MpPromo[]; whatsapp: WaPromo[]; synced_at: string | null };

const DIV_KEYS = ['marketplace', 'live', 'kol'];

export default async function PromoPage({ searchParams }: PageProps<'/promo'>) {
  await requirePage('promo', 'promosi');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const divisi = typeof sp.divisi === 'string' && DIV_KEYS.includes(sp.divisi) ? sp.divisi : null;
  let d: Promo;
  try {
    d = await rpc<Promo>('dash_promo', { p_from: f.from, p_to: f.to, p_platform: f.platform });
  } catch (e) {
    return <><PageHead title="Promosi" f={f} /><ErrorPanel error={e} /></>;
  }
  const all = d.marketplace;
  const rows = all.filter((p) => !divisi || p.division === divisi).map((p) => ({
    ...p, platform: mpPlatform(p.platform), jenis: KIND[p.kind] ?? p.kind, divisi: divisiLabel(p.division), name: p.name ?? '(tanpa nama)',
  }));
  const running = (k?: string) => all.filter((p) => p.state === 'berjalan' && (!k || p.division === k)).length;
  const waTotal = d.whatsapp.reduce((s, w) => s + num(w.total), 0);
  const waPromo = d.whatsapp.filter((w) => w.name !== '(tanpa promo)');
  const waPromoTotal = waPromo.reduce((s, w) => s + num(w.total), 0);
  // Tautan filter divisi mempertahankan filter tanggal/platform yang sedang dipakai
  const href = (k: string | null) => {
    const q = new URLSearchParams();
    for (const [key, v] of Object.entries(sp)) if (typeof v === 'string' && key !== 'divisi') q.set(key, v);
    if (k) q.set('divisi', k);
    const s = q.toString();
    return s ? `/promo?${s}` : '/promo';
  };
  const showWa = f.platform === 'all' || f.platform === 'whatsapp';
  return (
    <>
      <PageHead title="Promosi" f={f} updated={d.synced_at} source="promo Shopee & TikTok (sinkron tiap 3 jam) · campaign pesanan WA Commerce"
        desc="Promo yang aktif di rentang tanggal, dikelompokkan per divisi. Hanya dibaca dari marketplace dan WhatsApp; perubahan promo tetap dilakukan di Seller Center." />

      <section className="kpis">
        <Kpi lead label="Promo marketplace berjalan" cur={running()} f="int" note={`dari ${int(all.length)} promo yang aktif di rentang ini`} />
        {DIV_KEYS.map((k) => <Kpi key={k} label={`Berjalan · ${DIVISI[k]}`} cur={running(k)} f="int" />)}
        {showWa ? <Kpi label="Penjualan WA lewat promo" cur={waPromoTotal} f="rp"
          note={waTotal ? `${Math.round((waPromoTotal / waTotal) * 100)}% dari ${rp(waTotal, true)} penjualan WA` : 'belum ada penjualan WA'} /> : null}
      </section>

      <section className="panel stack">
        <div className="panel-head"><h2>Promo marketplace</h2><p>Divisi ditebak dari nama dan tipe promo: promo live → Live, affiliate/creator/KOL → KOL &amp; Affiliate, sisanya Marketplace.</p></div>
        <nav className="row" style={{ gap: 8, flexWrap: 'wrap' }} aria-label="Filter divisi">
          <Link className={`btn${divisi ? ' ghost' : ''}`} href={href(null)} aria-current={divisi ? undefined : 'page'}>Semua divisi</Link>
          {DIV_KEYS.map((k) => <Link key={k} className={`btn${divisi === k ? '' : ' ghost'}`} href={href(k)} aria-current={divisi === k ? 'page' : undefined}>{DIVISI[k]}</Link>)}
        </nav>
        <DataTable rows={rows} csv="promo-marketplace" label="Promo marketplace" initialSort={{ key: 'start_at' }} cols={[
          { key: 'platform', label: 'Platform', fmt: 'platform' },
          { key: 'jenis', label: 'Jenis' },
          { key: 'name', label: 'Nama promo', fmt: 'clip' },
          { key: 'divisi', label: 'Divisi' },
          { key: 'state', label: 'Status', fmt: 'tag' },
          { key: 'start_at', label: 'Mulai', fmt: 'datetime' },
          { key: 'end_at', label: 'Selesai', fmt: 'datetime' },
          { key: 'detail', label: 'Detail', fmt: 'clip' },
        ]} />
      </section>

      {showWa ? (
        <section className="panel stack">
          <div className="panel-head"><h2>Promo WhatsApp Commerce</h2><p>Penjualan per promo/campaign yang tercatat di pesanan WA (lunas), mengikuti rentang tanggal.</p></div>
          <DataTable rows={d.whatsapp} csv="promo-whatsapp" label="Promo WhatsApp" initialSort={{ key: 'total' }} cols={[
            { key: 'name', label: 'Promo / sumber', fmt: 'clip' },
            { key: 'orders', label: 'Order', fmt: 'int' },
            { key: 'total', label: 'Penjualan', fmt: 'rp' },
            { key: 'discount', label: 'Diskon', fmt: 'rp' },
            { key: 'first_at', label: 'Order pertama', fmt: 'datetime' },
            { key: 'last_at', label: 'Order terakhir', fmt: 'datetime' },
          ]} />
        </section>
      ) : null}
    </>
  );
}
