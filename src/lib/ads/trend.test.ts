import { describe, expect, it } from 'vitest';
import { campaignTrend, type Day } from './trend';

const days = (spendRev: [number, number][]): Day[] =>
  spendRev.map(([spend, revenue], i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, spend, revenue }));
const flat = (s: number, r: number, n = 7) => Array.from({ length: n }, () => [s, r] as [number, number]);
const TODAY = '2026-12-31';

describe('campaignTrend', () => {
  it('naikkan bila ROAS naik ≥10% dan omzet naik', () => {
    const t = campaignTrend(days([...flat(100_000, 500_000), ...flat(100_000, 700_000)]), TODAY);
    expect(t.verdict).toBe('naikkan');
    expect(Math.round(t.roasChangePct!)).toBe(40);
  });
  it('pertahankan bila stabil', () => {
    expect(campaignTrend(days([...flat(100_000, 500_000), ...flat(100_000, 520_000)]), TODAY).verdict).toBe('pertahankan');
  });
  it('pantau bila turun 10–30%', () => {
    expect(campaignTrend(days([...flat(100_000, 500_000), ...flat(100_000, 400_000)]), TODAY).verdict).toBe('pantau');
  });
  it('turunkan bila turun >30%', () => {
    expect(campaignTrend(days([...flat(100_000, 500_000), ...flat(100_000, 300_000)]), TODAY).verdict).toBe('turunkan');
  });
  it('turunkan bila spend jalan tanpa omzet 3 hari', () => {
    expect(campaignTrend(days([...flat(100_000, 500_000), ...flat(100_000, 500_000, 4), ...flat(100_000, 0, 3)]), TODAY).verdict).toBe('turunkan');
  });
  it('kurang data bila belum 14 hari atau spend kecil', () => {
    expect(campaignTrend(days(flat(100_000, 500_000, 7)), TODAY).verdict).toBe('kurang_data');
    expect(campaignTrend(days([...flat(1_000, 5_000), ...flat(1_000, 9_000)]), TODAY).verdict).toBe('kurang_data');
  });
  it('hari berjalan tidak dihitung', () => {
    const s = days([...flat(100_000, 500_000), ...flat(100_000, 500_000)]);
    expect(campaignTrend(s, s[s.length - 1].date).verdict).toBe('kurang_data');
  });
});
