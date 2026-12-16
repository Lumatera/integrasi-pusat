import { describe, expect, it } from 'vitest';
import fixture from './pareto.fixture.json';
import { delta, findings, formatPareto, rpj, type ParetoData } from './pareto';

const d = fixture as unknown as ParetoData;

describe('format angka laporan Pareto', () => {
  it('rupiah ringkas dan N/A untuk data kosong (bukan nol)', () => {
    expect(rpj(236800000)).toBe('Rp236,8 jt');
    expect(rpj(3520000000)).toBe('Rp3,52 M');
    expect(rpj(null)).toBe('N/A');
    expect(rpj(undefined)).toBe('N/A');
    expect(rpj(0)).toBe('Rp0');
  });
  it('perubahan persen; pembanding nol/kosong = N/A', () => {
    expect(delta(150, 100)).toBe('+50%');
    expect(delta(90, 100)).toBe('−10%');
    expect(delta(1, 0)).toBe('N/A');
    expect(delta(1, null)).toBe('N/A');
  });
});

describe('formatPareto', () => {
  const text = formatPareto(d);
  it('memuat enam bagian wajib', () => {
    for (const h of ['*1. Executive snapshot*', '*2. TikTok & Shopee', '*3. LIVE Shop', '*4. Winning SKU', '*5. Ads', '*6. Pareto keputusan*']) expect(text).toContain(h);
  });
  it('angka snapshot H-1 sesuai data', () => {
    expect(text).toContain('Gross *Rp94,7 jt*');
    expect(text).toContain('78,9% dari target Rp120 jt');
  });
  it('Shopee: traffic & viewers unik ditandai N/A, bukan 0', () => {
    expect(text).toContain('Traffic, konversi & sumber GMV Shopee: N/A');
    expect(text).toContain('viewers unik N/A (API Shopee)');
  });
  it('sesi tanpa metrik ditandai dan tidak jadi "sesi terbawah"', () => {
    expect(text).toContain('1 sesi tanpa metrik');
    expect(text).not.toMatch(/Bawah: \S+ [\d:–]+ Rp0 /);
  });
  it('affiliate LIVE dipisah dari official', () => {
    expect(text).toContain('Affiliate (terpisah): 41 sesi');
  });
  it('GMV atribusi iklan tidak dijumlah dengan GMV toko', () => {
    expect(text).toContain('tidak dijumlah dengan GMV toko');
    expect(text).not.toMatch(/total GMV atribusi/i);
  });
});

describe('findings', () => {
  it('maksimal temuan diurutkan dari dampak terbesar', () => {
    const fs = findings(d);
    for (let i = 1; i < fs.length; i++) expect(fs[i - 1].impact).toBeGreaterThanOrEqual(fs[i].impact);
  });
  it('SKU prioritas dengan stok < 14 hari jadi temuan', () => {
    expect(findings(d).some((f) => f.key === 'stock_SCNT-PLCE-100-BOX-U')).toBe(true);
  });
  it('kampanye kecil (spend < Rp500 rb) tidak jadi temuan ROAS', () => {
    expect(findings(d).some((f) => f.key.startsWith('roas_Kampanye kecil'))).toBe(false);
  });
});

describe('escape mrkdwn', () => {
  it('nama kampanye/host berisi <!channel> tidak jadi mention', () => {
    const x = structuredClone(d);
    x.ads.top_campaigns = [{ channel: 'TikTok GMV Max', campaign: '<!channel> <http://x|y>', spend: 1e6, revenue: 1e6, roas: 1 }];
    x.live.sessions!.tiktok_shop[0].host = '<@U123>';
    const text = formatPareto(x);
    expect(text).not.toContain('<!channel>');
    expect(text).not.toContain('<@U123>');
    expect(text).toContain('&lt;@U123&gt;');
  });
});

describe('perapian 16 Des', () => {
  it('baris affiliate disembunyikan kalau 0 sesi (Shopee)', () => {
    const shopee = formatPareto(d).split('• *Shopee*: 6 sesi')[1] ?? '';
    expect(shopee.split('*4.')[0]).not.toContain('Affiliate (terpisah)');
  });
  it('omzet berisiko stok pakai laju terendah (H-1 vs 7 hari)', () => {
    const f = findings(d).find((x) => x.key === 'stock_SCNT-PLCE-100-BOX-U')!;
    const s = d.skus!.find((x) => x.code === 'SCNT-PLCE-100-BOX-U')!;
    const price = Number(s.gmv_h1) / Number(s.qty_h1);
    expect(f.impact).toBeCloseTo((14 - Number(s.days_left)) * Number(s.qty_h1) * price, 0);
  });
});
