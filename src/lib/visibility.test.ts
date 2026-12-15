import { describe, expect, it } from 'vitest';
import { maskEmail, maskName, maskPhone, maskPii, seesMoney, seesPii } from './visibility';

const me = (o: Partial<{ full: boolean; ceo: boolean; division: string | null; divisionRole: 'leader' | 'staff' | null }>) =>
  ({ full: false, ceo: false, division: null, divisionRole: null, ...o });

describe('aturan role', () => {
  it('uang: developer, CEO, leader ya; staff tidak', () => {
    expect(seesMoney(me({ full: true }))).toBe(true);
    expect(seesMoney(me({ ceo: true }))).toBe(true);
    expect(seesMoney(me({ division: 'kol', divisionRole: 'leader' }))).toBe(true);
    expect(seesMoney(me({ division: 'kol', divisionRole: 'staff' }))).toBe(false);
  });
  it('data pembeli lengkap: developer dan divisi CRM saja (CEO tersamar)', () => {
    expect(seesPii(me({ full: true }))).toBe(true);
    expect(seesPii(me({ division: 'crm', divisionRole: 'staff' }))).toBe(true);
    expect(seesPii(me({ ceo: true }))).toBe(false);
    expect(seesPii(me({ division: 'live', divisionRole: 'leader' }))).toBe(false);
  });
});

describe('penyamaran', () => {
  it('nama, telepon, email', () => {
    expect(maskName('Budi Santoso')).toBe('Bu** Sa*****');
    expect(maskPhone('6281234567889')).toBe('6281******889');
    expect(maskPhone('6281234567889@c.us')).toBe('6281******889@c.us');
    expect(maskEmail('budi@mail.com')).toBe('b***@mail.com');
  });
  it('objek pelanggan tersamar, nama produk & angka tidak', () => {
    const r = maskPii({
      customers: [{ name: 'Budi Santoso', phone: '6281234567889', total: 250000 }],
      products: [{ name: 'Elite Extrait 50ml', qty: 2 }],
      message: 'hubungi saya di 081298765432 ya',
    });
    expect(r.customers[0]).toEqual({ name: 'Bu** Sa*****', phone: '6281******889', total: 250000 });
    expect(r.products[0]).toEqual({ name: 'Elite Extrait 50ml', qty: 2 });
    expect(r.message).toBe('hubungi saya di 0812*****432 ya');
  });
  it('kunci khusus pelanggan selalu tersamar', () => {
    expect(maskPii({ customer_name: 'Siti Aminah', alamat: 'Jl Melati 5' })).toEqual({ customer_name: 'Si** Am****', alamat: 'J* Me**** 5' });
  });
});

describe('maskPii — celah dari review keamanan', () => {
  it('menyamarkan nomor bertipe number di kunci telepon', () => {
    expect(maskPii({ phone: 6281234567889, qty: 12345678 })).toEqual({ phone: '6281******889', qty: 12345678 });
  });
  it('menyamarkan semua teks di dalam objek pelanggan', () => {
    const out = maskPii({ customer: { name: 'Budi Santoso', city: 'Bandung', mail: 'budi@mail.com' }, product: { name: 'Parfum Wangi' } });
    expect(out.customer.name).toBe('Bu** Sa*****');
    expect(out.customer.city).toBe('Ba*****');
    expect(out.customer.mail).not.toContain('budi@');
    expect(out.product.name).toBe('Parfum Wangi');
  });
});

describe('maskPhone — format dengan pemisah lain', () => {
  it('menangkap kurung, titik, garis miring', () => {
    for (const v of ['(0812) 345.6789', '0812/3456/789', '+62 (812) 3456-789']) expect(maskPhone(v)).not.toMatch(/\d{5}/);
    expect(maskPii({ phone: 'wa: 0812.3456.7890' })).toEqual({ phone: '0812*****890' });
  });
});
