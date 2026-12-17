import type { Metadata } from 'next';
import Link from 'next/link';
import { getMe, requirePage } from '@/lib/access';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { addDays, todayWib, validIso } from '@/lib/filters';
import { dateTime, int, rp } from '@/lib/format';
import { computeReport } from '@/lib/wild/data';
import { PRODUCTS, calendarWeeks, monthRange, productName, type ReportPayload } from '@/lib/wild/rules';
import { PrintButton } from '../print-button';
import '../print.css';

// Dokumen Report NAI untuk CV NAI (A4). Unduh = dialog cetak browser → Simpan sebagai PDF; nama file dari judul halaman.
type SP = Record<string, string | string[] | undefined>;
const ISO = { test: (v: string) => validIso(v) };
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const d = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const SKU: Record<string, string> = { DOMW50: 'SCNT-DOMW-50-BOX-U', DOMW100: 'SCNT-DOMW-100-BOX-U', SIDEFW50: 'SCNT-SIDEFW-50-BOX-U', SIDEFW100: 'SCNT-SIDEFW-100-BOX-U' };
const ORDER = ['DOMW50', 'DOMW100', 'SIDEFW50', 'SIDEFW100'];
const s = (sp: SP, k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');

function period(sp: SP): { kind: ReportPayload['kind']; from: string; to: string } {
  const kind = (['daily', 'weekly', 'monthly'].includes(s(sp, 'kind')) ? s(sp, 'kind') : 'weekly') as ReportPayload['kind'];
  if (kind === 'monthly') { const m = /^\d{4}-\d{2}$/.test(s(sp, 'bulan')) ? s(sp, 'bulan') : todayWib().slice(0, 7); return { kind, ...monthRange(m) }; }
  const to = ISO.test(s(sp, 'sampai')) ? s(sp, 'sampai') : addDays(todayWib(), -1);
  const from = kind === 'daily' ? (ISO.test(s(sp, 'dari')) ? s(sp, 'dari') : to) : ISO.test(s(sp, 'dari')) ? s(sp, 'dari') : addDays(to, -6);
  return { kind, from, to: kind === 'daily' ? from : to };
}

function docTitle(kind: string, from: string, to: string): string {
  if (kind === 'daily') return `Report NAI Harian - ${d(from)}`;
  if (kind === 'monthly') return `Report NAI Bulanan - ${MONTHS[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
  const wk = calendarWeeks(from.slice(0, 7)).findIndex((w) => w.from === from && w.to === to);
  const dd = (x: string) => `${Number(x.slice(8, 10))} ${SHORT[Number(x.slice(5, 7)) - 1]}`;
  return `Report NAI ${wk >= 0 ? `Week ${wk + 1} - ` : ''}${dd(from)} sd ${dd(to)} ${to.slice(0, 4)}`;
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const sp = await searchParams;
  // Metadata bisa dirender terpisah dari halaman: cek akses dulu sebelum membaca data report.
  const me = await getMe();
  if (!me || me.hostCode || !(me.full || me.ceo)) return { title: { absolute: 'Report NAI' } };
  if (s(sp, 'id')) {
    const { data } = await db().from('ws_reports').select('kind, period_from, period_to, version').eq('id', Number(s(sp, 'id'))).maybeSingle();
    if (data) return { title: { absolute: `${docTitle(data.kind, data.period_from, data.period_to)}${data.version > 1 ? ` v${data.version}` : ''}` } };
  }
  const p = period(sp);
  return { title: { absolute: docTitle(p.kind, p.from, p.to) } };
}

export default async function ReportCetak({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePage('wild', 'report');
  const sp = await searchParams;
  const view = async () => {
    let p: ReportPayload; let meta: { version: number; created_at: string; status: string } | null = null;
    if (s(sp, 'id')) {
      const { data, error } = await db().from('ws_reports').select('payload, version, created_at, status').eq('id', Number(s(sp, 'id'))).single();
      if (error) throw error;
      p = data.payload as ReportPayload; meta = data;
    } else {
      const x = period(sp);
      p = await computeReport(x.kind, x.from, x.to);
    }
    const now = dateTime(new Date().toISOString());
    const kindLabel = p.kind === 'daily' ? 'Harian' : p.kind === 'weekly' ? 'Mingguan' : 'Bulanan';
    const prods = ORDER.map((c) => p.products.find((x) => x.code === c)!).filter(Boolean);
    const t = p.totals;
    // Hak NAI hanya dari parameter. Bila kosong, tidak ada angka bawaan: tampil "–" dan masuk daftar perlu verifikasi.
    const nai = p.naiPct;
    const naiTxt = nai == null ? '–' : `${Math.round(nai * 100)}%`;
    const naiRp = (v: number | null | undefined) => (v == null || nai == null ? '–' : rp(Math.round(v * nai)));
    const tarif = Object.fromEntries(prods.map((x) => [x.code, x.hargaDasar]));
    const days = p.dailyBy ?? p.daily.map((r) => ({ d: r.d, total: r.qty, DOMW50: 0, SIDEFW50: 0, DOMW100: 0, SIDEFW100: 0 }));
    const daysWithData = days.filter((r) => r.total > 0).length;
    const grossTotal = prods.every((x) => x.basis != null && x.hargaDasar != null) ? prods.reduce((a, x) => a + (x.basis ?? 0) * (x.hargaDasar ?? 0), 0) : null;
    const alloc35 = grossTotal != null && t.invoice != null ? grossTotal - t.invoice : null;
    const adj = p.adjRows ?? [];
    const val = (code: string, qty: number) => (tarif[code] == null ? null : qty * (tarif[code] ?? 0));
    const adjLabel = (r: (typeof adj)[number]) => {
      const parts = (r.note ?? '').split(' · ');
      return (r.kind === 'retur' ? parts[1] : parts[0])?.trim() || '–';
    };
    // Baris dengan tanggal, produk, dan keterangan yang sama digabung (qty dijumlah) supaya rincian ringkas.
    const sumAdj = (k: 'retur' | 'complimentary') => {
      const src = adj.filter((r) => r.kind === k);
      const byKey = new Map<string, { date: string; product: string; label: string; qty: number }>();
      for (const r of src) {
        const label = adjLabel(r);
        const key = `${r.date}|${r.product}|${label}`;
        const g = byKey.get(key) ?? { date: r.date, product: r.product, label, qty: 0 };
        g.qty += r.qty; byKey.set(key, g);
      }
      const rows = [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.product) - ORDER.indexOf(b.product) || a.label.localeCompare(b.label));
      const q = src.reduce((a, r) => a + r.qty, 0);
      const v = src.every((r) => tarif[r.product] != null) ? src.reduce((a, r) => a + (val(r.product, r.qty) ?? 0), 0) : null;
      return { q, v, rows, n: src.length };
    };
    const ret = sumAdj('retur'); const comp = sumAdj('complimentary');
    const head = (title: string) => (
      <div className="doc-head">
        <div><div className="doc-brand">SCENTPLUS</div><div className="doc-sub">PT AROMANTIKA KREASI NUSANTARA</div></div>
        <div className="doc-to">UNTUK CV NAI</div>
        <h1 className="doc-title">{title}</h1>
        <div className="doc-period">{d(p.from)}{p.from === p.to ? '' : ` - ${d(p.to)}`}</div>
        <div className="doc-line">DOMINANT WILD &amp; SIDE EFFECT WILD</div>
      </div>
    );
    const foot = (n: number) => <div className="doc-foot"><span>Diunduh {now} WIB</span><span>Report NAI | Bagian {n} dari 3</span></div>;

    return (
      <div className="doc">
        <div className="row no-print" style={{ gap: 8, marginBottom: 12 }}>
          <Link className="btn ghost" href="/wild/report">← Report NAI</Link>
          <PrintButton label="Unduh PDF" />
          <span className="small muted">Pilih “Simpan sebagai PDF” di dialog cetak. Nama file mengikuti judul report.</span>
        </div>

        <section className="doc-page">
          {head(`Report Penjualan ${kindLabel}`)}
          <div className="doc-meta">
            {meta ? <>VERSI {meta.version} - REPORT TERSIMPAN{meta.status !== 'final' ? ' (DIGANTIKAN VERSI BARU)' : ''}. Angka dan cutoff tetap pada versi ini.<br />Data report diambil &amp; dikunci: {dateTime(meta.created_at)} WIB.</>
              : <>PRATINJAU - BELUM FINAL. Angka dihitung dari data saat ini dan dapat berubah sampai report diterbitkan Final.<br />Data dihitung: {dateTime(p.generatedAt)} WIB.</>}
            <br />Waktu unduh PDF: {now} WIB.
          </div>
          <div className="doc-hero">
            <div><div className="doc-hero-label">REKAP {naiTxt} - ACUAN</div><div className="doc-hero-value">{t.invoice == null ? '–' : rp(t.invoice)}</div></div>
            <div className="doc-hero-side"><b>{int(p.kind === 'monthly' ? t.final : t.sales)} pcs {p.kind === 'monthly' ? 'basis bulanan' : 'sales'}</b><span>{daysWithData}/{days.length} tanggal tersedia</span></div>
          </div>
          <h2 className="doc-h2">Rincian per SKU</h2>
          <table className="doc-table">
            <thead><tr><th>Produk / SKU</th><th className="num">Sales pcs</th><th className="num">Retur pcs</th><th className="num">Comp. pcs</th><th className="num">Basis acuan</th><th className="num">Rekap {naiTxt}</th></tr></thead>
            <tbody>
              {prods.map((x) => (
                <tr key={x.code}>
                  <td><b>{productName(x.code).replace('ml', ' ml')}</b><div className="doc-sku">{SKU[x.code]}</div></td>
                  <td className="num">{int(x.sales)}</td><td className="num">{int(x.returInfo ?? x.retur)}</td><td className="num">{int(x.compInfo ?? x.comp)}</td>
                  <td className="num">{x.basis == null || x.hargaDasar == null ? '–' : rp(x.basis * x.hargaDasar)}</td><td className="num">{x.invoice == null ? '–' : rp(x.invoice)}</td>
                </tr>
              ))}
              <tr className="doc-total"><td>TOTAL</td><td className="num">{int(t.sales)}</td><td className="num">{int(t.returInfo ?? t.retur)}</td><td className="num">{int(t.compInfo ?? t.comp)}</td>
                <td className="num">{grossTotal == null ? '–' : rp(grossTotal)}</td><td className="num">{t.invoice == null ? '–' : rp(t.invoice)}</td></tr>
            </tbody>
          </table>
          <h2 className="doc-h2">Total Retur &amp; Complimentary - {p.formula === 'sales_minus_return_plus_comp' ? 'masuk basis periode ini (metode Juni-Juli)' : 'terpisah dari tagihan sales'}</h2>
          <table className="doc-table doc-compact">
            <thead><tr><th>Jenis</th><th className="num">Qty</th><th className="num">Acuan 100%</th><th className="num">Acuan {naiTxt}</th><th>Perlakuan</th></tr></thead>
            <tbody>
              <tr><td>Retur</td><td className="num">{int(ret.q)}</td><td className="num">{ret.v == null ? '–' : rp(ret.v)}</td><td className="num">{naiRp(ret.v)}</td>
                <td>{p.formula === 'sales_only' ? 'Dilampirkan, bukan kewajiban (barang kembali dari customer)' : 'Mengurangi basis periode'}</td></tr>
              <tr><td>Complimentary</td><td className="num">{int(comp.q)}</td><td className="num">{comp.v == null ? '–' : rp(comp.v)}</td><td className="num">{naiRp(comp.v)}</td>
                <td>{p.formula === 'sales_only' ? (t.compDue !== undefined ? 'Kewajiban ke NAI, ditagihkan bulan ini' : 'Kewajiban ke NAI, ditagihkan di report bulanan') : 'Menambah basis periode'}</td></tr>
            </tbody>
          </table>
          {t.compDue !== undefined ? (
            <div className="doc-hero"><div><div className="doc-hero-label">TOTAL KEWAJIBAN BULAN INI</div><div className="doc-hero-value">{t.totalDue == null ? '–' : rp(t.totalDue)}</div></div>
              <div className="doc-hero-side"><b>Rekap sales {t.invoice == null ? '–' : rp(t.invoice)}</b><span>+ complimentary {t.compDue == null ? '–' : rp(t.compDue)}</span></div></div>
          ) : null}
          <p className="doc-p">REKAP OPERASIONAL - BELUM DIREKONSILIASI PKS. Juni-Juli: basis = sales - retur + complimentary. Mulai Agustus: basis = sales saja (mingguan dan bulanan); retur dilampirkan dan bukan kewajiban; complimentary menjadi kewajiban ke NAI sebesar nilai acuan {naiTxt} dan ditagihkan di report bulanan. Tarif acuan pemilik: 50 ml {rp(tarif.DOMW50)}; 100 ml {rp(tarif.DOMW100)}.</p>
          <p className="doc-p">Alokasi {nai == null ? '–' : `${Math.round((1 - nai) * 100)}%`} acuan: {alloc35 == null ? '–' : rp(alloc35)}. PKS: Gross Revenue penerimaan customer - biaya penjualan aktual = Net Revenue hak NAI; tidak dikalikan {naiTxt} lagi. HPP sudah termasuk hak NAI. Alokasi biaya AKN bukan laba otomatis.</p>
          <p className="doc-p">Gross Revenue, biaya penjualan aktual, progres kewajiban, dan pembayaran terverifikasi: menunggu rekonsiliasi Finance.</p>
          <h2 className="doc-h2">HPP Produksi sales - 50 ml {rp(prods.find((x) => x.code === 'DOMW50')?.hpp)} / 100 ml {rp(prods.find((x) => x.code === 'DOMW100')?.hpp)}</h2>
          <table className="doc-table doc-plain"><tbody>
            <tr><td>DOMW 50 ml</td><td className="num">{rp(prods.find((x) => x.code === 'DOMW50')?.hppTotal)}</td><td>DOMW 100 ml</td><td className="num">{rp(prods.find((x) => x.code === 'DOMW100')?.hppTotal)}</td></tr>
            <tr><td>SIDEFW 50 ml</td><td className="num">{rp(prods.find((x) => x.code === 'SIDEFW50')?.hppTotal)}</td><td>SIDEFW 100 ml</td><td className="num">{rp(prods.find((x) => x.code === 'SIDEFW100')?.hppTotal)}</td></tr>
          </tbody></table>
          {p.issues.length ? <p className="doc-p doc-warn">Perlu verifikasi: {p.issues.join(' ')}</p> : null}
          {foot(1)}
        </section>

        <section className="doc-page">
          {head('Report NAI - lanjutan')}
          <h2 className="doc-h2">Catatan data</h2>
          <p className="doc-p">Rekap operasional belum direkonsiliasi PKS. Nilai tarif bukan Gross Revenue terverifikasi; rekap {naiTxt} bukan Net Revenue aktual atau pembayaran.</p>
          <p className="doc-p">Retur dan complimentary mengikuti tanggal pencatatan sumber. Retur tersedia dilaporkan periodik sesuai Pasal 12 ayat 8. Akumulasi bulanan tidak dibagi ke hari lain; ketiadaan catatan tidak membuktikan nihil koreksi.</p>
          <p className="doc-p">Juni-Juli 2026: (sales - retur + complimentary) × {naiTxt}. Mulai Agustus 2026: sales saja × {naiTxt} untuk report mingguan dan bulanan. Retur bukan kewajiban pembayaran ke NAI (barang kembali dari customer). Complimentary adalah barang keluar gratis yang menjadi tanggung jawab AKN; dibayar ke NAI sebesar nilai acuan {naiTxt} dan dilampirkan pada report bulanan.</p>
          <p className="doc-p">HPP termasuk hak NAI, tidak ditagihkan kembali.</p>
          <p className="doc-p">Retur = Database Return OUT kategori Penjualan berstatus Layak; complimentary = seluruh barang Wild keluar tanpa pembelian (spreadsheet Barang In dan Out).</p>
          <h2 className="doc-h2">Rincian Retur &amp; Complimentary</h2>
          <p className="doc-p">Retur dan complimentary ditampilkan terpisah dari sales.{p.formula === 'sales_only' ? ' Retur tidak mengurangi tagihan sales; complimentary ditagihkan pada report bulanan.' : ''}</p>
          {([['retur', 'Retur periode', ret, 'Status', 'Tidak ada catatan retur pada periode ini.'], ['complimentary', 'Complimentary periode', comp, 'Kategori', 'Tidak ada catatan complimentary pada periode ini.']] as const).map(([k, title, g, labelHead, empty]) => (
            <div key={k} className="doc-block">
              <h3 className="doc-h3">{title} <span className="doc-h3-sub">{int(g.q)} pcs{g.n > g.rows.length ? ` · ${g.n} catatan digabung menjadi ${g.rows.length} baris` : ''}</span></h3>
              {g.rows.length ? (
                <table className="doc-table doc-compact">
                  <thead><tr><th>Tanggal</th><th>Produk / SKU</th><th>{labelHead}</th><th className="num">Qty</th><th className="num">Acuan 100%</th><th className="num">Rekap {naiTxt}</th></tr></thead>
                  <tbody>
                    {g.rows.map((r) => {
                      const v = val(r.product, r.qty);
                      return (
                        <tr key={`${r.date}|${r.product}|${r.label}`}>
                          <td className="doc-nowrap">{d(r.date)}</td>
                          <td>{productName(r.product).replace('ml', ' ml')}<div className="doc-sku">{SKU[r.product] ?? r.product}</div></td>
                          <td>{r.label}</td>
                          <td className="num">{int(r.qty)}</td>
                          <td className="num">{v == null ? '–' : rp(v)}</td>
                          <td className="num">{naiRp(v)}</td>
                        </tr>
                      );
                    })}
                    <tr className="doc-total"><td colSpan={3}>TOTAL {k === 'retur' ? 'RETUR' : 'COMPLIMENTARY'}</td><td className="num">{int(g.q)}</td>
                      <td className="num">{g.v == null ? '–' : rp(g.v)}</td><td className="num">{naiRp(g.v)}</td></tr>
                  </tbody>
                </table>
              ) : <p className="doc-p">{empty}</p>}
            </div>
          ))}
          {foot(2)}
        </section>

        <section className="doc-page">
          {head('Report NAI - lanjutan')}
          <h2 className="doc-h2">Rincian Penyerapan Harian</h2>
          <p className="doc-p">Qty sales harian per SKU dari data yang sama dengan rekap di halaman 1 (tidak dijumlahkan ulang dari report lain).</p>
          <table className="doc-table">
            <thead><tr><th>Tanggal</th>{ORDER.map((c) => <th key={c} className="num">{c.replace(/(\d+)$/, ' $1 ml')}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>
              {days.map((r) => <tr key={r.d}><td>{d(r.d)}</td>{ORDER.map((c) => <td key={c} className="num">{int((r as Record<string, number>)[c] ?? 0)}</td>)}<td className="num">{int(r.total)} pcs</td></tr>)}
            </tbody>
          </table>
          <h2 className="doc-h2">Cutoff sumber &amp; waktu rekap</h2>
          <p className="doc-p">Channel sumber: Shopee, TikTok Shop, Lazada, dan WhatsApp Commerce.</p>
          <p className="doc-p">Cutoff data tiap sumber (sinkronisasi berhasil, WIB): {(p.sources ?? []).map((x) => `${x.label} ${x.at ? dateTime(x.at) : '–'}`).join('; ') || '–'}.</p>
          <p className="doc-p">Shopee/TikTok: pesanan dibayar, tanggal order; WhatsApp non-COD: tanggal bayar; COD: sejak dikirim; Lazada: item tidak batal/gagal/retur. Pesanan batal/belum dibayar dikeluarkan. Bundle diurai ke komponen; SKU dicocokkan persis.</p>
          <p className="doc-p">Produk: {PRODUCTS.map((x) => `${x.name} (${SKU[x.code]})`).join(', ')}.</p>
          {foot(3)}
        </section>
      </div>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <ErrorPanel error={e} />;
  }
}
