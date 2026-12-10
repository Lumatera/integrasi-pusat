import { describe, expect, it } from 'vitest';
import { coreOf, suggestComponents } from './bundle-suggest';

// Contoh kode nyata dari master & order (Des 2026)
const SINGLES = [
  'SCNT-DOM-50-BOX-M', 'SCNT-DOM-100-BOX-M', 'SCNT-FIO-5-BOX-U', 'SCNT-FIO-50-BOX-U', 'SCNT-FIO2-50-BOX-U',
  'SCNT-925-50-BOX-U', 'SCNT-925-100-BOX-U', 'SCNT-925-ARI-50-BOX-U', 'SCNT-925-MRA-50-BOX-U', 'SCNT-925-MRA-100-BOX-U',
  'SCNT-ELT-50-BOX-M', 'SCNT-WG-5-BOX-U', 'SCNT-WG-JT-50-BOX-U', 'SCNT-505-JL-50-BOX-U', 'SCNT-505-JL-100-BOX-U',
  'SCNT-PLCE-50-BOX-U', 'SCNT-STAY-35-BOX-M', 'SCNT-SIDEFW-50-BOX-U', 'SCNT-DOMW-100-BOX-M',
];

describe('coreOf', () => {
  it('mengambil inti kode SKU tunggal', () => {
    expect(coreOf('SCNT-925-ARI-50-BOX-U')).toBe('925-ARI-50');
    expect(coreOf('BUKAN-POLA')).toBeNull();
  });
});

describe('suggestComponents', () => {
  it('dua komponen sederhana', () => {
    expect(suggestComponents('DOM-50-FIO-5-B', SINGLES)).toEqual({
      components: [{ code: 'SCNT-DOM-50-BOX-M', qty: 1 }, { code: 'SCNT-FIO-5-BOX-U', qty: 1 }], unknown: [],
    });
  });
  it('pencocokan terpanjang: 925-ARI-50 bukan 925-…', () => {
    expect(suggestComponents('925-ARI-50-ELT-50-WG-5-B', SINGLES).components.map((c) => c.code))
      .toEqual(['SCNT-925-ARI-50-BOX-U', 'SCNT-ELT-50-BOX-M', 'SCNT-WG-5-BOX-U']);
  });
  it('inti bertingkat: 925-MRA-100 lalu 925-50', () => {
    expect(suggestComponents('925-MRA-100-925-50-B', SINGLES).components.map((c) => c.code))
      .toEqual(['SCNT-925-MRA-100-BOX-U', 'SCNT-925-50-BOX-U']);
  });
  it('505-JL dan WG-JT', () => {
    expect(suggestComponents('505-JL-50-FIO-5-WG-5-B', SINGLES).components.map((c) => c.code))
      .toEqual(['SCNT-505-JL-50-BOX-U', 'SCNT-FIO-5-BOX-U', 'SCNT-WG-5-BOX-U']);
    expect(suggestComponents('WG-JT-50-925-50-B', SINGLES).components.map((c) => c.code))
      .toEqual(['SCNT-WG-JT-50-BOX-U', 'SCNT-925-50-BOX-U']);
  });
  it('komponen sama dua kali menjadi qty 2', () => {
    expect(suggestComponents('DOM-50-DOM-50-B', SINGLES).components).toEqual([{ code: 'SCNT-DOM-50-BOX-M', qty: 2 }]);
  });
  it('segmen tak dikenal dilaporkan', () => {
    const r = suggestComponents('DOM-50-XYZ-9-B', SINGLES);
    expect(r.components).toEqual([{ code: 'SCNT-DOM-50-BOX-M', qty: 1 }]);
    expect(r.unknown).toEqual(['XYZ', '9']);
  });
});
