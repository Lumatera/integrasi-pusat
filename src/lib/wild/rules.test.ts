import { describe, expect, it } from 'vitest';
import { achievement, buildReport, calendarWeeks, evaluationMonths, monthlyQty, poStatus, rekapValue, weeklyVsDaily, type AggRow, type ReportParams } from './rules';

const agg: AggRow[] = [
  { d: '2026-08-01', channel: 'shopee', product: 'DOMW50', qty: 10, orders: 9, value: 1000 },
  { d: '2026-08-01', channel: 'whatsapp', product: 'DOMW50', qty: 2, orders: 2, value: 200 },
  { d: '2026-08-02', channel: 'tiktok_shop', product: 'SIDEFW100', qty: 5, orders: 5, value: 500 },
  { d: '2026-08-09', channel: 'shopee', product: 'DOMW50', qty: 99, orders: 1, value: 1 },
];
const params = (f: ReportParams['formula'] = 'sales_only'): ReportParams => ({
  formula: f, formulaAtEnd: f, naiPct: 0.65, hargaDasar: { DOMW50: 100, SIDEFW50: 100, DOMW100: 200, SIDEFW100: 200 },
});

describe('target PKS', () => {
  it('pencapaian tidak dibatasi 100%', () => {
    expect(achievement(6000, 5500).ratio).toBeCloseTo(6000 / 5500);
    expect(achievement(6000, 5500).remaining).toBe(-500);
    expect(achievement(10, 0).ratio).toBeNull();
  });
  it('bulan evaluasi pertama mulai tanggal launching', () => {
    const m = evaluationMonths('2026-06-15', '2026-08-03');
    expect(m.map((x) => x.month)).toEqual(['2026-06', '2026-07', '2026-08']);
    expect(m[0]).toEqual({ month: '2026-06', from: '2026-06-15', to: '2026-06-30' });
  });
});

describe('laporan', () => {
  it('daily & weekly hanya sales, tanpa retur & complimentary', () => {
    const r = buildReport('weekly', '2026-08-01', '2026-08-07', agg, [{ kind: 'retur', product: 'DOMW50', qty: 3 }], params());
    const d = r.products.find((p) => p.code === 'DOMW50')!;
    expect(d.sales).toBe(12);
    expect(d.retur).toBe(0);
    expect(d.final).toBe(12);
    expect(r.totals.sales).toBe(17);
    expect(d.byChannel).toEqual({ shopee: 10, whatsapp: 2 });
  });
  it('monthly Agustus dst.: sama dengan weekly + kewajiban complimentary 65%, retur bukan kewajiban', () => {
    expect(monthlyQty(100, 7, 3)).toBe(96);
    const r = buildReport('monthly', '2026-08-01', '2026-08-31', agg,
      [{ kind: 'retur', product: 'DOMW50', qty: 3 }, { kind: 'complimentary', product: 'DOMW50', qty: 1 }], params());
    const d = r.products.find((p) => p.code === 'DOMW50')!;
    expect(d.sales).toBe(111);
    expect(d.final).toBe(111);
    expect(d.basis).toBe(111);
    expect(d.invoice).toBe(Math.round(111 * 100 * 0.65));
    expect(r.totals.returValue).toBe(Math.round(3 * 100 * 0.65));   // dilampirkan, bukan kewajiban
    expect(r.totals.compDue).toBe(Math.round(1 * 100 * 0.65));
    expect(r.totals.totalDue).toBe((r.totals.invoice ?? 0) + 65);
  });
  it('weekly Agustus dst.: complimentary tidak ditagihkan (masuk report bulanan)', () => {
    const r = buildReport('weekly', '2026-08-01', '2026-08-07', agg, [{ kind: 'complimentary', product: 'DOMW50', qty: 2 }], params());
    expect(r.totals.compDue).toBeUndefined();
    expect(r.totals.totalDue).toBe(r.totals.invoice);
  });
  it('monthly Juni–Juli: metode lama sales − retur + complimentary', () => {
    const r = buildReport('monthly', '2026-07-01', '2026-07-31', agg,
      [{ kind: 'retur', product: 'DOMW50', qty: 3 }, { kind: 'complimentary', product: 'DOMW50', qty: 1 }], params('sales_minus_return_plus_comp'));
    expect(r.products.find((p) => p.code === 'DOMW50')!.final).toBe(r.products.find((p) => p.code === 'DOMW50')!.sales - 2);
    expect(r.totals.compDue).toBeUndefined();
  });
  it('formula Juni–Juli memakai sales − retur + complimentary', () => {
    const r = buildReport('weekly', '2026-08-01', '2026-08-07', agg, [{ kind: 'retur', product: 'DOMW50', qty: 2 }], params('sales_minus_return_plus_comp'));
    expect(r.products.find((p) => p.code === 'DOMW50')!.basis).toBe(10);
  });
  it('periode yang melewati perubahan formula tidak menghitung invoice', () => {
    const r = buildReport('weekly', '2026-07-28', '2026-08-03', agg, [], { ...params('sales_minus_return_plus_comp'), formulaAtEnd: 'sales_only' });
    expect(r.totals.invoice).toBeNull();
    expect(r.issues.join(' ')).toMatch(/perubahan formula/);
  });
  it('harga dasar kosong: nilai invoice tidak dikarang', () => {
    const r = buildReport('daily', '2026-08-01', '2026-08-01', agg, [], { ...params(), hargaDasar: {} });
    expect(r.totals.invoice).toBeNull();
    expect(r.totals.basis).toBe(12);
    expect(r.issues.length).toBeGreaterThan(0);
  });
  it('weekly sama dengan akumulasi daily', () => {
    const w = buildReport('weekly', '2026-08-01', '2026-08-07', agg, [], params());
    const ds = ['2026-08-01', '2026-08-02'].map((d) => buildReport('daily', d, d, agg, [], params()));
    expect(weeklyVsDaily(w, ds).every((x) => x.diff === 0)).toBe(true);
  });
});

describe('PO', () => {
  it('barang dalam perjalanan bukan barang diterima', () => {
    const s = poStatus(72500, [
      { product: 'DOMW50', qty_sent: 20000, qty_received: 19990 },
      { product: 'DOMW50', qty_sent: 20000, qty_received: null },
    ]);
    expect(s).toEqual({ po: 72500, sent: 40000, received: 19990, inTransit: 20000, notReceived: 52510 });
  });
});

describe('tarif acuan & rekap 65% (cocok dengan situs lama Wild Series Control)', () => {
  const tarif = { DOMW50: 250000, SIDEFW50: 250000, DOMW100: 350000, SIDEFW100: 350000 };
  it('report mingguan 22–30 Nov 2026: 1.254 pcs → Rp245.765.000', () => {
    expect(rekapValue({ DOMW50: 169, DOMW100: 272, SIDEFW50: 439, SIDEFW100: 374 }, tarif, 0.65)).toBe(245765000);
  });
  it('kewajiban HPP sejak awal: 72.206 pcs diterima → Rp12.505.870.000', () => {
    expect(rekapValue({ DOMW50: 35323, SIDEFW50: 25000, DOMW100: 8971, SIDEFW100: 2912 }, tarif, 0.65)).toBe(12505870000);
  });
  it('tarif kosong → null (tidak ditebak)', () => {
    expect(rekapValue({ DOMW50: 1 }, { DOMW50: null }, 0.65)).toBeNull();
    expect(rekapValue({ DOMW50: 1 }, tarif, null)).toBeNull();
  });
  it('buildReport weekly sales saja: tagihan dari sales, retur/comp hanya informasi', () => {
    const agg = [
      { d: '2026-11-22', channel: 'shopee', product: 'DOMW50', qty: 169, orders: 100, value: null },
      { d: '2026-11-22', channel: 'shopee', product: 'DOMW100', qty: 272, orders: 100, value: null },
      { d: '2026-11-22', channel: 'shopee', product: 'SIDEFW50', qty: 439, orders: 100, value: null },
      { d: '2026-11-22', channel: 'shopee', product: 'SIDEFW100', qty: 374, orders: 100, value: null },
    ];
    const adj = [{ kind: 'retur' as const, product: 'DOMW50', qty: 12 }, { kind: 'complimentary' as const, product: 'DOMW50', qty: 3 }];
    const r = buildReport('weekly', '2026-11-22', '2026-11-30', agg, adj, { formula: 'sales_only', formulaAtEnd: 'sales_only', naiPct: 0.65, hargaDasar: tarif, hpp: { DOMW50: 49100, SIDEFW50: 49100, DOMW100: 73000, SIDEFW100: 73000 } });
    expect(r.totals.invoice).toBe(245765000);
    expect(r.totals.gross).toBe(378100000);
    expect(r.totals.retur).toBe(0);
    expect(r.totals.returInfo).toBe(12);
    expect(r.totals.returValue).toBe(1950000);
    expect(r.products.find((p) => p.code === 'DOMW50')?.hppTotal).toBe(169 * 49100);
  });
  it('minggu kalender November: 22–30', () => {
    expect(calendarWeeks('2026-11').map((w) => [w.from, w.to])).toEqual([['2026-11-01', '2026-11-07'], ['2026-11-08', '2026-11-14'], ['2026-11-15', '2026-11-21'], ['2026-11-22', '2026-11-30']]);
  });
});
