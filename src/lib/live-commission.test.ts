import { describe, expect, it } from 'vitest';
import { SHIFT_WAJIB_DEFAULT, leaderCommission, leaderRate, shiftWajib, type Params } from './live-commission';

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

  it('tarif berjenjang menurut capaian divisi', () => {
    expect(leaderRate(0.649)).toBe(0);
    expect(leaderRate(0.65)).toBe(0.0007);
    expect(leaderRate(0.849)).toBe(0.0007);
    expect(leaderRate(0.85)).toBe(0.0012);
    expect(leaderRate(0.9)).toBe(0.0012);
    expect(leaderRate(1)).toBe(0.0017);
  });
  it('tiap leader dapat penuh; 0,02% sudah termasuk tarif tanpa syarat kehadiran', () => {
    const l = leaderCommission(base(0.9, 50_000_000, [0.5, 0.6]), ['KARIN', 'TOMMY']);
    expect(l.utama).toBe(3_600_000);
    expect(l.dibayar).toBe(3_600_000);
    expect(l.total).toBe(7_200_000);
    expect(l.dipotong).toBe(false);
  });
  it('dibatasi sisa anggaran, dibagi rata', () => {
    const l = leaderCommission(base(1.05, 5_000_001, [0.8]), ['KARIN', 'TOMMY']);
    expect(l.dipotong).toBe(true);
    expect(l.dibayar).toBe(2_500_000);
    expect(l.sisaAkhir).toBe(1);
  });
  it('tanpa target divisi -> belum bisa dihitung', () => {
    const l = leaderCommission(base(null, 1_000_000, []), ['KARIN']);
    expect(l.dibayar).toBeNull();
    expect(l.total).toBe(0);
  });
});
