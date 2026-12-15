'use client';

import { useActionState, useMemo, useState } from 'react';
import { importCsv, saveBundlePrice, saveMapping, saveSingle, type ActionState, type ImportState } from './actions';
import { int, rp } from '@/lib/format';

export interface SingleRow {
  id: number; sku_code: string; name: string; brand: string | null; category: string | null; status: string; unit: string | null;
  hpp: number; price: number | null; stock: number; allocated: number; stock_tracked: boolean; updated_at: string;
}

function Msg({ s }: { s?: ActionState }) {
  if (!s) return null;
  return s.error ? <span className="small neg" role="alert">{s.error}</span> : s.ok ? <span className="small pos" role="status">{s.ok}</span> : null;
}

function SingleEditRow({ r, money }: { r: SingleRow; money: boolean }) {
  const [state, action, pending] = useActionState(saveSingle, undefined);
  const available = r.stock - r.allocated;
  return (
    <tr>
      <td className="nowrap">{r.sku_code}</td>
      <td><span className="clip" title={r.name}>{r.name}</span></td>
      <td>{r.status === 'AKTIF' ? <span className="tag ok">Aktif</span> : <span className="tag">Non aktif</span>}</td>
      <td className="num">{r.stock_tracked ? int(available) : <span className="muted" title="Tidak ada di file stok gudang">tidak dilacak</span>}</td>
      <td className="num">{int(r.allocated)}</td>
      <td>
        <form action={action} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <input type="hidden" name="id" value={r.id} />
          <input className="input num" name="stock" defaultValue={r.stock_tracked ? r.stock : ''} placeholder={r.stock_tracked ? undefined : 'tidak dilacak'} title={r.stock_tracked ? undefined : 'Isi angka (termasuk 0) lalu Simpan untuk mulai melacak stok'} aria-label={`Stok ${r.sku_code}`} style={{ width: 80 }} inputMode="numeric" />
          {money ? <input className="input num" name="hpp" data-format="decimal-id" defaultValue={r.hpp} aria-label={`HPP ${r.sku_code}`} style={{ width: 96 }} inputMode="decimal" /> : null}
          <input className="input num" name="price" data-format="decimal-id" defaultValue={r.price ?? ''} placeholder="harga" aria-label={`Harga ${r.sku_code}`} style={{ width: 104 }} inputMode="decimal" />
          <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan'}</button>
          <Msg s={state} />
        </form>
      </td>
    </tr>
  );
}

// money=false (staff): kolom HPP tidak dirender; nilainya juga sudah dikosongkan di server.
export function SingleTable({ rows, money }: { rows: SingleRow[]; money: boolean }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('AKTIF');
  const shown = useMemo(() => rows.filter((r) => (status === 'all' || r.status === status)
    && (!q || `${r.sku_code} ${r.name}`.toLowerCase().includes(q.toLowerCase()))), [rows, q, status]);
  return (
    <div className="stack">
      <div className="row">
        <input className="input" placeholder="Cari kode atau nama…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari SKU" />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="AKTIF">Aktif</option><option value="NON AKTIF">Non aktif</option><option value="all">Semua</option>
        </select>
        <span className="muted small">{int(shown.length)} SKU · edit stok{money ? ', HPP,' : ''} atau harga lalu Simpan. Setiap perubahan tercatat di log.</span>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Kode SKU</th><th>Nama</th><th>Status</th><th className="num">Stok tersedia</th><th className="num">Dialokasikan</th>
              <th>{money ? 'Stok · HPP · Harga' : 'Stok · Harga'}</th>
            </tr>
          </thead>
          <tbody>{shown.length ? shown.map((r) => <SingleEditRow key={r.id} r={r} money={money} />) : <tr><td colSpan={6} className="empty">Tidak ada SKU yang cocok. Ubah kata kunci atau pilih status &quot;Semua&quot;.</td></tr>}</tbody>
        </table>
      </div>
    </div>
  );
}

export interface BundleRow {
  id: number; bundle_code: string; name: string; status: string; price: number | null; hpp: number; stock: number | null;
  untracked_components: number; hpp_estimated: boolean; components: { sku_code: string; qty: number; hpp: number; available: number; tracked: boolean }[];
}

function BundlePriceForm({ r }: { r: BundleRow }) {
  const [state, action, pending] = useActionState(saveBundlePrice, undefined);
  return (
    <form action={action} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <input type="hidden" name="id" value={r.id} />
      <input className="input num" name="price" data-format="decimal-id" defaultValue={r.price ?? ''} placeholder="harga" style={{ width: 104 }} aria-label={`Harga ${r.bundle_code}`} />
      <button className="btn ghost" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Simpan'}</button>
      <Msg s={state} />
    </form>
  );
}

export function BundleTable({ rows, money }: { rows: BundleRow[]; money: boolean }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => rows.filter((r) => !q || `${r.bundle_code} ${r.name} ${r.components.map((c) => c.sku_code).join(' ')}`.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  return (
    <div className="stack">
      <div className="row">
        <input className="input" placeholder="Cari kode bundling, nama, atau komponen…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari bundling" />
        <span className="muted small">{int(shown.length)} bundling{money ? ' · HPP = jumlah HPP komponen × qty' : ''} · stok = min(stok komponen ÷ qty)</span>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Kode</th><th>Nama</th><th>Komponen</th>{money ? <th className="num">HPP</th> : null}<th className="num">Stok</th><th>Harga</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{r.bundle_code}{r.status !== 'AKTIF' ? <> <span className="tag">non aktif</span></> : null}</td>
                <td><span className="clip" title={r.name}>{r.name}</span></td>
                <td className="small">
                  {r.components.map((c) => (
                    <div key={c.sku_code}>{c.qty}× {c.sku_code}{c.tracked ? '' : <span className="muted"> (tidak dilacak)</span>}</div>
                  ))}
                </td>
                {money ? <td className="num">{rp(r.hpp)}{r.hpp_estimated ? <div className="small muted" title="Memakai pouch/tas/stiker dengan HPP 0">belum akurat</div> : null}</td> : null}
                <td className="num">{r.stock == null ? <span className="muted">tidak dilacak</span> : int(r.stock)}</td>
                <td><BundlePriceForm r={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Daftar kode untuk isian target cukup dirender sekali per halaman (lihat SkuCodeList), tidak di setiap baris.
export function SkuCodeList({ codes }: { codes: string[] }) {
  return <datalist id="sku-codes">{codes.map((c) => <option key={c} value={c} />)}</datalist>;
}

export function MappingForm({ preset }: { codes?: string[]; preset?: { platform: string; platform_sku_id: string; seller_sku?: string } }) {
  const [state, action, pending] = useActionState(saveMapping, undefined);
  return (
    <form action={action} className="row" style={{ gap: 6 }}>
      <select className="input" name="platform" defaultValue={preset?.platform ?? 'shopee'} aria-label="Platform">
        <option value="shopee">Shopee</option><option value="tiktok_shop">TikTok Shop</option><option value="whatsapp">WhatsApp</option>
      </select>
      <input className="input" name="platform_sku_id" defaultValue={preset?.platform_sku_id} placeholder="SKU ID marketplace" required aria-label="SKU ID marketplace" style={{ width: 190 }} />
      <input type="hidden" name="seller_sku" value={preset?.seller_sku ?? ''} />
      <input className="input" name="target_code" list="sku-codes" placeholder="Kode SKU internal / bundling" required aria-label="Kode SKU internal" style={{ width: 230 }} />
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Petakan'}</button>
      <Msg s={state} />
    </form>
  );
}

const KIND_LABEL: Record<string, string> = {
  single: 'SKU tunggal (MASTER_SKU_TUNGGAL)', hpp: 'HPP (HPP.csv, kolom TOTAL HPP)', stock: 'Stok gudang (MASTER-STOCK)', bundle: 'Bundling (MASTER_SKU_BUNDLING)',
};

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState | undefined, FormData>(importCsv, undefined);
  return (
    <div className="stack">
      <form action={action} className="row">
        <select className="input" name="kind" defaultValue="single" aria-label="Jenis file">
          {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input" type="file" name="file" accept=".csv,text/csv" required aria-label="File CSV" />
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Memvalidasi…' : 'Validasi & import'}</button>
      </form>
      <p className="small muted">
        Urutan untuk data baru: SKU tunggal → HPP → stok → bundling. Satu error saja membuat seluruh file ditolak (tidak ada import sebagian).
        Import stok menjadi titik cutoff: pengurangan stok dari order hanya untuk order setelah import stok.
      </p>
      {state?.message ? <div className={state.ok ? 'notice' : 'notice neg'} role={state.ok ? 'status' : 'alert'}><b>{state.ok ? 'Berhasil' : 'Ditolak'}:</b> {state.message}</div> : null}
      {state?.errors?.length ? (
        <div className="table-wrap" style={{ maxHeight: 280 }}>
          <table className="t"><thead><tr><th>Baris</th><th>Error</th></tr></thead>
            <tbody>{state.errors.map((e, i) => <tr key={i}><td className="num">{e.row ?? '–'}</td><td className="neg">{e.message}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
      {state?.warnings?.length ? (
        <div className="table-wrap" style={{ maxHeight: 220 }}>
          <table className="t"><thead><tr><th>Baris</th><th>Peringatan</th></tr></thead>
            <tbody>{state.warnings.map((e, i) => <tr key={i}><td className="num">{e.row ?? '–'}</td><td>{e.message}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
