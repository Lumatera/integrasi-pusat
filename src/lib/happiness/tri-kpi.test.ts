import { describe, expect, it } from 'vitest';
import { cplRatio, resolveTriAuto, ratioScore, roasRatio, scoreTriKpi, withTriDefaults } from './tri-kpi';

const act = { revenue: 100_000_000, chats: 500, leads: 40, paid: 450, campaigns: 30 };
// Bulan lalu sama persis dengan bulan ini → target default = actual → capaian 100%.
const TRI_DEFAULT_INPUT = withTriDefaults(null, act);

describe('tri-kpi', () => {
  it('rasio dibatasi 120%', () => {
    expect(ratioScore(200, 100, 30)).toEqual({ ratio: 1.2, skor: 36 });
    expect(ratioScore(50, 100, 20)).toEqual({ ratio: 0.5, skor: 10 });
    expect(ratioScore(10, 0, 20).skor).toBeNull();
  });

  it('ROAS di bawah minimum = 0, di atas target dibatasi', () => {
    expect(roasRatio(1.1, 1.5, 1.2)).toBe(0);
    expect(roasRatio(1.5, 1.5, 1.2)).toBe(1);
    expect(roasRatio(3, 1.5, 1.2)).toBe(1.2);
  });

  it('CPL terbalik', () => {
    expect(cplRatio(5000, 10000)).toBe(1.2);
    expect(cplRatio(20000, 10000)).toBe(0.5);
  });

  it('target default = actual bulan lalu → 100% untuk revenue, chat, eksekusi campaign', () => {
    const r = scoreTriKpi(TRI_DEFAULT_INPUT, act, null);
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x.skor]));
    expect(by.revenue).toBe(30);
    expect(by.chats).toBe(20);
    expect(by.execution).toBe(10);
    expect(by.roas).toBeNull();
    expect(r.total).toBe(60);
    expect(r.bobotTerisi).toBe(60);
    expect(r.growthEligible).toBeNull();
  });

  it('semua terisi penuh = 100, maksimal 120', () => {
    const full = withTriDefaults({ ...TRI_DEFAULT_INPUT,
      planningPct: 100, trackingPct: 100, adSpend: 6_000_000, paidRevenue: 9_000_000, paidLeads: 600, cplTarget: 10_000, efficiencyPct: 100,
      community: { plan: 4, actual: 4 }, social: { plan: 10, actual: 10 }, cta: { plan: 5, actual: 5 },
    });
    expect(scoreTriKpi(full, act, null).total).toBe(100);
    const max = withTriDefaults({ ...full, planningPct: 150, trackingPct: 150, paidRevenue: 99e6, cplTarget: 1e9, efficiencyPct: 150,
      community: { plan: 1, actual: 9 }, social: { plan: 1, actual: 9 }, cta: { plan: 1, actual: 9 } });
    expect(scoreTriKpi(max, { ...act, revenue: 1e9, chats: 9999, campaigns: 99 }, null).total).toBe(120);
  });

  it('target kosong tanpa data bulan lalu → skor null, isian manual menang', () => {
    expect(withTriDefaults(null, null).targetRevenue).toBe(0);
    expect(scoreTriKpi(withTriDefaults(null, null), act, null).rows[0].skor).toBeNull();
    expect(withTriDefaults({ targetRevenue: 80e6 }, act).targetRevenue).toBe(80e6);
  });

  it('angka otomatis dipakai bila isian manual kosong', () => {
    const auto = { adSpend: 20e6, paidRevenue: 31e6, paidLeads: 235, ctaActual: 1 };
    const r = resolveTriAuto(withTriDefaults(null, act), auto);
    expect(r.input.adSpend).toBe(20e6);
    expect(r.input.cta.actual).toBe(1);
    expect(r.sources).toEqual({ adSpend: 'otomatis', paidRevenue: 'otomatis', paidLeads: 'otomatis', ctaActual: 'otomatis' });
    const m = resolveTriAuto(withTriDefaults({ adSpend: 6e6 }, act), { ...auto, ctaActual: null });
    expect(m.input.adSpend).toBe(6e6);
    expect(m.sources.adSpend).toBe('manual');
    expect(m.sources.ctaActual).toBe('kosong');
    expect(scoreTriKpi(r.input, act, null).roas).toBeCloseTo(1.55);
  });

  it('growth bonus ≥30%, isian manual mengalahkan otomatis', () => {
    const r = scoreTriKpi(withTriDefaults({ prevRevenue: 40_000_000 }, act), { ...act, revenue: 52_000_000 }, 1);
    expect(r.growth).toBeCloseTo(0.3);
    expect(r.growthEligible).toBe(true);
    expect(scoreTriKpi(TRI_DEFAULT_INPUT, { ...act, revenue: 60e6 }, 50e6).growthEligible).toBe(false);
  });
});
