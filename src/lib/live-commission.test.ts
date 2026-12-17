import { describe, expect, it } from 'vitest';
import { SHIFT_WAJIB_DEFAULT, leaderCommission, leaderRate, leaderShares, shiftWajib, type Params } from './live-commission';

const base: Params = { tarif_utama: 0.013, faktor_divisi_bawah: 0.8, plafon_total: 0.015, plafon_bonus: 0.002, shift_wajib: 26 };

describe('shiftWajib', () => {
  it('memakai bawaan per tipe kerja bila belum diatur', () => {
    expect(shiftWajib(base, 'full_time')).toBe(36);
    expect(shiftWajib(base, 'freelance')).toBe(26);
    expect(shiftWajib(base, 'part_time')).toBe(12);
    expect(SHIFT_WAJIB_DEFAULT.part_time).toBe(12);
  });
  it('memakai isian parameter per tipe bila ada', () => {
    expect(shiftWajib({ ...base, shift_wajib_tipe: { full_time: 40 } }, 'full_time')).toBe(40);
    expect(shiftWajib({ ...base, shift_wajib_tipe: { full_time: 40 } }, 'freelance')).toBe(26);
  });
  it('host tanpa tipe kerja memakai shift_wajib umum', () => {
    expect(shiftWajib(base, null)).toBe(26);
    expect(shiftWajib({ ...base, shift_wajib: 30 }, undefined)).toBe(30);
  });
});

describe('leaderCommission', () => {
  const base = (capDiv: number | null, sisa: number, kehadiran: (number | null)[]) => ({
    rows: kehadiran.map((k, i) => ({ host: `H${i}`, eligible: true, kehadiran: k })),
    summary: { totalDasar: 3_000_000_000, capDiv, sisa },
  }) as unknown as Parameters<typeof leaderCommission>[0];

  it('tarif pool berjenjang menurut capaian divisi', () => {
    expect(leaderRate(0.649)).toBe(0);
    expect(leaderRate(0.65)).toBe(0.0015);
    expect(leaderRate(0.849)).toBe(0.0015);
    expect(leaderRate(0.85)).toBe(0.0025);
    expect(leaderRate(0.999)).toBe(0.0025);
    expect(leaderRate(1)).toBe(0.003);
  });
  it('porsi Tommy 60 / Karin 40, urutan daftar leader tidak berpengaruh', () => {
    expect(leaderShares(['KARIN', 'TOMMY'])).toEqual([0.4, 0.6]);
    expect(leaderShares(['tommy ', 'karin'])).toEqual([0.6, 0.4]);
    expect(leaderShares(['A', 'B'])).toEqual([0.5, 0.5]);
  });
  it('simulasi Karin: dasar Rp2.732.800.000, capaian 80% -> pool 0,15% dibagi 60:40', () => {
    const l = leaderCommission({ ...base(0.8, 11_500_000, []), summary: { totalDasar: 2_732_800_000, capDiv: 0.8, sisa: 11_500_000 } } as never, ['KARIN', 'TOMMY']);
    expect(l.pool).toBe(4_099_200);
    expect(l.rows.find((r) => r.name === 'TOMMY')?.dibayar).toBe(2_459_520);
    expect(l.rows.find((r) => r.name === 'KARIN')?.dibayar).toBe(1_639_680);
    expect(l.total).toBe(4_099_200);
    expect(l.sisaAkhir).toBe(7_400_800);
    expect(l.dipotong).toBe(false);
  });
  it('dibatasi sisa anggaran, sisa dibagi dengan porsi yang sama', () => {
    const l = leaderCommission(base(1.05, 5_000_000, [0.8]), ['KARIN', 'TOMMY']);
    expect(l.pool).toBe(9_000_000);
    expect(l.dipotong).toBe(true);
    expect(l.rows.map((r) => r.dibayar)).toEqual([2_000_000, 3_000_000]);
    expect(l.rows.map((r) => r.hitung)).toEqual([3_600_000, 5_400_000]);
    expect(l.sisaAkhir).toBe(0);
  });
  it('tanpa target divisi -> belum bisa dihitung', () => {
    const l = leaderCommission(base(null, 1_000_000, []), ['KARIN']);
    expect(l.pool).toBeNull();
    expect(l.rows[0].dibayar).toBeNull();
    expect(l.total).toBe(0);
  });
});
