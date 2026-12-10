'use client';

import { useActionState, useState } from 'react';
import { createBundle, createSingle, type ActionState } from './actions';

function Result({ s }: { s?: ActionState }) {
  return <p className={`small${s?.error ? ' neg' : s?.ok ? ' pos' : ''}`} aria-live="polite" style={{ margin: 0 }}>{s?.error ?? s?.ok ?? ''}</p>;
}

// Form SKU tunggal baru. defaultCode/defaultName bisa diisi dari daftar SKU marketplace yang belum ter-mapping.
export function CreateSingleForm({ defaultCode, defaultName }: { defaultCode?: string; defaultName?: string }) {
  const [state, action, pending] = useActionState(createSingle, undefined);
  return (
    <form action={action} className="stack" style={{ gap: 10 }} key={defaultCode ?? 'baru'}>
      <div className="sku-form-grid">
        <label className="field-col"><span>Kode SKU <span className="neg">*</span></span><input className="input" name="sku_code" required defaultValue={defaultCode} placeholder="mis. SCNT-925-50-BOX-U" autoComplete="off" spellCheck={false} /></label>
        <label className="field-col sku-span2"><span>Nama produk <span className="neg">*</span></span><input className="input" name="name" required defaultValue={defaultName} placeholder="mis. Scentplus 925 Extrait de Parfum 50ml Box" /></label>
        <label className="field-col">Brand<input className="input" name="brand" placeholder="mis. Scentplus" /></label>
        <label className="field-col">Kategori<input className="input" name="category" placeholder="mis. Parfum" /></label>
        <label className="field-col">Satuan<input className="input" name="unit" defaultValue="PCS" /></label>
        <label className="field-col">HPP (Rp)<input className="input num" name="hpp" data-format="decimal-id" inputMode="decimal" placeholder="mis. 55.152" /></label>
        <label className="field-col">Harga jual (Rp)<input className="input num" name="price" data-format="decimal-id" inputMode="decimal" placeholder="opsional" /></label>
        <label className="field-col">Stok awal<input className="input num" name="stock" inputMode="numeric" placeholder="kosong = tidak dilacak" /></label>
        <label className="field-col">Barcode<input className="input" name="barcode" autoComplete="off" spellCheck={false} placeholder="opsional" /></label>
        <label className="field-col">Status
          <select className="input" name="status" defaultValue="AKTIF"><option value="AKTIF">Aktif</option><option value="NON AKTIF">Non aktif</option></select>
        </label>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Tambah SKU tunggal'}</button>
        <Result s={state} />
      </div>
    </form>
  );
}

// Form bundling baru: komponen = SKU tunggal yang sudah ada + qty. HPP & stok bundling dihitung otomatis dari komponen.
export function CreateBundleForm({ defaultCode, defaultName }: { defaultCode?: string; defaultName?: string }) {
  const [state, action, pending] = useActionState(createBundle, undefined);
  const [rows, setRows] = useState([0]);
  const [next, setNext] = useState(1);
  const add = () => { setRows((r) => [...r, next]); setNext((n) => n + 1); };
  const remove = (id: number) => setRows((r) => (r.length > 1 ? r.filter((x) => x !== id) : r));
  return (
    <form action={action} className="stack" style={{ gap: 10 }} key={defaultCode ?? 'baru'}>
      <div className="sku-form-grid">
        <label className="field-col"><span>Kode bundling <span className="neg">*</span></span><input className="input" name="bundle_code" required defaultValue={defaultCode} placeholder="mis. ELT-50-DOM-50-B" autoComplete="off" spellCheck={false} /></label>
        <label className="field-col sku-span2"><span>Nama bundling <span className="neg">*</span></span><input className="input" name="name" required defaultValue={defaultName} placeholder="mis. Special BUY 1 GET 1 Edition" /></label>
        <label className="field-col">Brand<input className="input" name="brand" placeholder="mis. Scentplus" /></label>
        <label className="field-col">Kategori<input className="input" name="category" placeholder="mis. Bundling" /></label>
        <label className="field-col">Harga jual (Rp)<input className="input num" name="price" data-format="decimal-id" inputMode="decimal" placeholder="opsional" /></label>
        <label className="field-col">Status
          <select className="input" name="status" defaultValue="AKTIF"><option value="AKTIF">Aktif</option><option value="NON AKTIF">Non aktif</option></select>
        </label>
      </div>
      <fieldset className="sku-comps">
        <legend>Komponen <span className="neg">*</span> <span className="small muted">(SKU tunggal dari master + jumlah per bundling)</span></legend>
        {rows.map((id, i) => (
          <div key={id} className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <input className="input" name="comp_code" list="sku-codes" placeholder="Kode SKU tunggal" aria-label={`Kode komponen ${i + 1}`} autoComplete="off" spellCheck={false} style={{ flex: 1, minWidth: 0 }} />
            <input className="input num" name="comp_qty" inputMode="numeric" defaultValue={1} aria-label={`Qty komponen ${i + 1}`} style={{ width: 72 }} />
            <button type="button" className="btn ghost" onClick={() => remove(id)} disabled={rows.length === 1} aria-label={`Hapus komponen ${i + 1}`}>✕</button>
          </div>
        ))}
        <button type="button" className="btn ghost" onClick={add} style={{ alignSelf: 'flex-start' }}>+ Tambah komponen</button>
      </fieldset>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <button className="btn" type="submit" disabled={pending}>{pending ? 'Menyimpan…' : 'Tambah bundling'}</button>
        <Result s={state} />
      </div>
    </form>
  );
}
