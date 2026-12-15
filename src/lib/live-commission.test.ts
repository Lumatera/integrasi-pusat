import { describe, expect, it } from 'vitest';
import { SHIFT_WAJIB_DEFAULT, shiftWajib, type Params } from './live-commission';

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
