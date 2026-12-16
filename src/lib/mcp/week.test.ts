import { describe, expect, it } from 'vitest';
import { growthPct, weekRange } from './week';

describe('weekRange', () => {
  it('default: 7 hari lengkap sampai kemarin + periode pembanding sama panjang', () => {
    expect(weekRange({}, '2026-12-16')).toEqual({ from: '2026-12-09', to: '2026-12-15', prevFrom: '2026-12-02', prevTo: '2026-12-08' });
  });
  it('rentang custom 3 hari dibanding 3 hari sebelumnya', () => {
    expect(weekRange({ dari: '2026-12-01', sampai: '2026-12-03' }, '2026-12-16')).toEqual({ from: '2026-12-01', to: '2026-12-03', prevFrom: '2026-11-28', prevTo: '2026-11-30' });
  });
});

describe('growthPct', () => {
  it('menghitung % dengan 1 desimal', () => expect(growthPct(110, 100)).toBe(10));
  it('null bila pembanding 0 atau bukan angka', () => {
    expect(growthPct(5, 0)).toBeNull();
    expect(growthPct(5, null)).toBeNull();
  });
});
