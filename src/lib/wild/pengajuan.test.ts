import { describe, expect, it } from 'vitest';
import { allowedTransitions, checkTransition } from './pengajuan';

describe('alur Pengajuan Harga', () => {
  it('BD mengajukan draft; Marketplace tidak bisa', () => {
    expect(checkTransition('draft', 'review', 'bd', {})).toBeNull();
    expect(checkTransition('draft', 'review', 'marketplace', {})).toMatch(/hanya untuk peran/);
  });
  it('persetujuan NAI hanya oleh pemilik dan wajib referensi bukti', () => {
    expect(checkTransition('nai', 'approved', 'finance', { naiRef: 'x' })).toMatch(/hanya untuk peran/);
    expect(checkTransition('nai', 'approved', 'pemilik', {})).toMatch(/referensi bukti/);
    expect(checkTransition('nai', 'approved', 'pemilik', { naiRef: 'Email NAI 3 Des 2026' })).toBeNull();
  });
  it('lompat langkah ditolak', () => {
    expect(checkTransition('draft', 'approved', 'pemilik', { naiRef: 'x' })).toMatch(/tidak bisa diubah/);
    expect(checkTransition('evaluated', 'draft', 'pemilik', { note: 'x' })).toMatch(/tidak bisa diubah/);
  });
  it('evaluasi oleh Finance wajib isi hasil', () => {
    expect(checkTransition('implemented', 'evaluated', 'finance', { evaluation: ' ' })).toMatch(/hasil evaluasi/);
    expect(checkTransition('implemented', 'evaluated', 'finance', { evaluation: 'Qty 120, gap target turun' })).toBeNull();
  });
  it('tanpa peran tidak ada tombol', () => {
    expect(allowedTransitions('review', null)).toEqual([]);
    expect(allowedTransitions('review', 'finance').map((t) => t.to)).toEqual(['nai', 'draft']);
  });
});
