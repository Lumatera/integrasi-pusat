import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { parseCsv, parseIdNumber } from './csv';
import { bundleHpp, bundleStock, validateBundle, validateHpp, validateSingle, validateStock } from './import';

describe('parseIdNumber', () => {
  it('membaca titik sebagai pemisah ribuan', () => {
    expect(parseIdNumber('10.350')).toBe(10350);
    expect(parseIdNumber('109.797')).toBe(109797);
    expect(parseIdNumber('1.234.567')).toBe(1234567);
    expect(parseIdNumber('0')).toBe(0);
    expect(parseIdNumber('12,5')).toBe(12.5);
  });
  it('menolak teks bukan angka', () => {
    expect(parseIdNumber('abc')).toBeNull();
    expect(parseIdNumber('1.2')).toBeNull();
    expect(parseIdNumber('')).toBeNull();
    expect(parseIdNumber('11%')).toBeNull();
  });
});

describe('parseCsv', () => {
  it('menangani kutip dan koma', () => {
    expect(parseCsv('a,"b,c","d ""e"""\n1,2,3')).toEqual([['a', 'b,c', 'd "e"'], ['1', '2', '3']]);
  });
});

const SINGLE_H = 'NO,MASTER SKU,SKU NAME,BRAND,CATEGORY,JENIS SKU,STATUS,UNIT,BARCODE,QTY STOCK';
describe('validateSingle', () => {
  it('menerima file valid dan mengabaikan QTY STOCK', () => {
    const r = validateSingle(`${SINGLE_H}\n1,A-1,Satu,SCENTPLUS,PARFUME,SKU TUNGGAL,AKTIF,PCS,,541`);
    expect(r.ok).toBe(true);
    expect(r.rows[0]).toMatchObject({ sku_code: 'A-1', status: 'AKTIF' });
    expect(r.warnings.some((w) => w.message.includes('QTY STOCK'))).toBe(true);
  });
  it('menolak seluruh file bila ada kode dobel', () => {
    const r = validateSingle(`${SINGLE_H}\n1,A-1,Satu,,,,AKTIF,PCS,,\n2,A-1,Dua,,,,AKTIF,PCS,,\n3,B-1,Tiga,,,,AKTIF,PCS,,`);
    expect(r.ok).toBe(false);
    expect(r.rows).toEqual([]);
  });
  it('menolak header yang salah', () => {
    expect(validateSingle('KODE,NAMA\nA,B').ok).toBe(false);
  });
  it('memaksa ABENK menjadi NON AKTIF', () => {
    const r = validateSingle(`${SINGLE_H}\n1,SCNT-925-ABENK-100-BOX-U,Abenk,,,,AKTIF,PCS,,0`);
    expect(r.rows[0].status).toBe('NON AKTIF');
  });
});

const BUNDLE_H = 'No,MASTER SKU BUNDLING,SKU NAME,SKU TUNGGAL 1,SKU TUNGGAL 2,SKU TUNGGAL 3,SKU TUNGGAL 4,SKU TUNGGAL 5,BRAND,CATEGORY,JENIS SKU,STATUS,UNIT';
const known = new Set(['A', 'B', 'C']);
describe('validateBundle', () => {
  it('menghitung qty dari SKU yang berulang', () => {
    const r = validateBundle(`${BUNDLE_H}\n1,X-B,Bundle,A,A,B,,,SCENTPLUS,PRODUK BUNDLING,SKU BUNDLING,AKTIF,PACK`, known);
    expect(r.ok).toBe(true);
    expect(r.rows[0].components).toEqual([{ sku_code: 'A', qty: 2 }, { sku_code: 'B', qty: 1 }]);
  });
  it('dedupe kode dobel dengan komponen identik (warning)', () => {
    const r = validateBundle(`${BUNDLE_H}\n1,X-B,Bundle,A,B,,,,S,P,SB,AKTIF,PACK\n2,X-B,Bundle,B,A,,,,S,P,SB,AKTIF,PACK`, known);
    expect(r.ok).toBe(true);
    expect(r.rows).toHaveLength(1);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('error untuk kode dobel dengan komponen berbeda', () => {
    const r = validateBundle(`${BUNDLE_H}\n1,X-B,Bundle,A,B,,,,S,P,SB,AKTIF,PACK\n2,X-B,Bundle,A,C,,,,S,P,SB,AKTIF,PACK`, known);
    expect(r.ok).toBe(false);
  });
  it('error untuk komponen yang tidak ada di master', () => {
    expect(validateBundle(`${BUNDLE_H}\n1,X-B,Bundle,A,Z,,,,S,P,SB,AKTIF,PACK`, known).ok).toBe(false);
  });
  it('baris tanpa STATUS/UNIT/BRAND menjadi AKTIF, PACK', () => {
    const r = validateBundle(`${BUNDLE_H}\n824,X-B,Bundle,A,B,,,,,,,,`, known);
    expect(r.ok).toBe(true);
    expect(r.rows[0]).toMatchObject({ status: 'AKTIF', unit: 'PACK' });
  });
});

describe('validateStock', () => {
  it('menolak stok bukan bilangan bulat', () => {
    expect(validateStock('SKU Pusat ERP,Qty Stock,Dialokasikan Pesanan\nA,1.5x,0', known).ok).toBe(false);
  });
  it('menerima stok valid', () => {
    const r = validateStock('SKU Pusat ERP,Qty Stock,Dialokasikan Pesanan\nA,10,2\nB,0,0', known);
    expect(r.rows).toEqual([{ sku_code: 'A', stock: 10, allocated: 2 }, { sku_code: 'B', stock: 0, allocated: 0 }]);
  });
});

describe('perhitungan bundling', () => {
  it('HPP bundling = jumlah HPP komponen x qty', () => {
    expect(bundleHpp([{ qty: 2, hpp: 10000, available: 0, tracked: true }, { qty: 1, hpp: 5000, available: 0, tracked: false }])).toBe(25000);
  });
  it('stok bundling = min(stok tersedia / qty) dibulatkan ke bawah, komponen tidak dilacak diabaikan', () => {
    expect(bundleStock([{ qty: 2, hpp: 0, available: 7, tracked: true }, { qty: 1, hpp: 0, available: 10, tracked: true }, { qty: 1, hpp: 0, available: 0, tracked: false }])).toBe(3);
    expect(bundleStock([{ qty: 1, hpp: 0, available: 5, tracked: false }])).toBeNull();
  });
});

// Uji terhadap file master asli bila tersedia di mesin ini (atur lewat SKU_MASTER_DIR).
// File dibaca di beforeAll, bukan di badan describe: badan describe tetap dijalankan
// saat koleksi walau suite dilewati, jadi membaca file di sana membuat ENOENT di mesin lain.
const DIR = process.env.SKU_MASTER_DIR ?? '/Users/maul/marketplace-dashboard';
describe.runIf(existsSync(`${DIR}/MASTER_SKU_TUNGGAL.csv`))('file master asli', () => {
  let single: ReturnType<typeof validateSingle>;
  let hpp: ReturnType<typeof validateHpp>;
  let codes: Set<string>;
  beforeAll(() => {
    single = validateSingle(readFileSync(`${DIR}/MASTER_SKU_TUNGGAL.csv`, 'utf8'));
    codes = new Set(single.rows.map((r) => r.sku_code));
    hpp = validateHpp(readFileSync(`${DIR}/HPP.csv`, 'utf8'), codes);
    for (const r of hpp.rows) if (r.create) codes.add(r.sku_code);
  });
  it('SKU tunggal: 187 baris valid', () => {
    expect(single.ok).toBe(true);
    expect(single.rows).toHaveLength(187);
  });
  it('HPP: aturan khusus diterapkan', () => {
    expect(hpp.ok).toBe(true);
    const m = new Map(hpp.rows.map((r) => [r.sku_code, r]));
    expect(m.get('SCNT-DOM-50-BOX-M')?.hpp).toBe(48840);
    expect(m.get('SCNT-DOM-100-BOX-M')?.hpp).toBe(83250);
    expect(m.get('SCNT-DOM-35-BOX-M')?.hpp).toBe(31310);
    expect(m.get('SCNT-DOMW-50-BOX-U')?.hpp).toBe(86570);
    expect(m.get('SCNT-DOMW-100-BOX-U')?.hpp).toBe(111310);
    expect(m.get('POUCH-ADD-ON')?.hpp).toBe(0);
    expect(m.get('SCNT-925-TDS-50-BOX-U')).toMatchObject({ create: true, hpp: 80152 });
    expect(hpp.rows.filter((r) => r.create)).toHaveLength(4);
  });
  it('stok: 96 SKU', () => {
    const st = validateStock(readFileSync(`${DIR}/MASTER-STOCK.csv`, 'utf8'), codes);
    expect(st.ok).toBe(true);
    expect(st.rows).toHaveLength(96);
  });
  it('bundling: valid, dobel identik digabung', () => {
    const b = validateBundle(readFileSync(`${DIR}/MASTER_SKU_BUNDLING.csv`, 'utf8'), codes);
    expect(b.errors).toEqual([]);
    expect(b.rows).toHaveLength(837 - 9);
  });
});
