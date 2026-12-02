// Analisa Tab Ads (dihitung dari data yang sudah dibaca halaman, tanpa query tambahan).
export interface DayRow { date: string; spend: number; revenue: number; byChannel: Record<string, number> }
export interface Camp { platform: string; campaign_id: string; campaign_name: string | null; spend: number; revenue: number; clicks: number; impressions: number; conversions: number }

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);

// Rata-rata GMV harian paruh awal vs paruh akhir rentang
export function halves(days: DayRow[]) {
  if (days.length < 4) return null;
  const mid = Math.floor(days.length / 2);
  const avg = (xs: DayRow[]) => xs.reduce((s, d) => s + d.revenue, 0) / xs.length;
  const a = avg(days.slice(0, mid)); const b = avg(days.slice(mid));
  return { firstAvg: a, secondAvg: b, change: a ? (b - a) / a : null, firstTo: days[mid - 1].date, secondFrom: days[mid].date };
}

// Lonjakan dan penurunan GMV harian terbesar dibanding hari sebelumnya, dengan kanal penyumbang perubahan terbesar
export function swings(days: DayRow[], k = 3) {
  const rows = days.slice(1).map((d, i) => {
    const prev = days[i];
    const delta = d.revenue - prev.revenue;
    const chans = new Set([...Object.keys(d.byChannel), ...Object.keys(prev.byChannel)]);
    let top = ''; let topDelta = 0;
    for (const c of chans) { const x = n(d.byChannel[c]) - n(prev.byChannel[c]); if (Math.abs(x) > Math.abs(topDelta)) { topDelta = x; top = c; } }
    return { date: d.date, revenue: d.revenue, prev: prev.revenue, delta, pct: prev.revenue ? delta / prev.revenue : null, channel: top, channelDelta: topDelta };
  });
  return {
    spikes: rows.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, k),
    drops: rows.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, k),
  };
}

function median(xs: number[]) { const s = xs.filter((x) => x > 0).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; }

// Diagnosa per kampanye. Pembanding ROAS: target ROAS kanal bila ada, selain itu ROAS rata-rata kanal di rentang ini.
export function diagnose(camps: Camp[], roasRef: Record<string, number | null>) {
  const totalSpend = camps.reduce((s, c) => s + c.spend, 0);
  const medCpc = median(camps.map((c) => (c.clicks ? c.spend / c.clicks : 0)));
  return camps.filter((c) => c.spend > 0).map((c) => {
    const roas = c.spend ? c.revenue / c.spend : null;
    const ctr = c.impressions ? c.clicks / c.impressions : null;
    const cpc = c.clicks ? c.spend / c.clicks : null;
    const ref = roasRef[c.platform] ?? null;
    const share = totalSpend ? c.spend / totalSpend : 0;
    let status = 'Stabil'; let action = 'Pertahankan, pantau harian.';
    if (c.revenue <= 0) { status = 'Belum ada omzet'; action = 'Hentikan atau perbaiki targeting dan kreatif.'; }
    else if (ref && roas != null && roas < ref * 0.6 && share >= 0.02) { status = 'Boros'; action = `ROAS jauh di bawah acuan ${ref.toFixed(2)}x: turunkan budget atau evaluasi produk dan target.`; }
    else if (ref && roas != null && roas >= ref * 1.4) { status = 'Potensial'; action = `ROAS di atas acuan ${ref.toFixed(2)}x: naikkan budget bertahap 10–20%.`; }
    else if (ctr != null && c.impressions >= 1000 && ctr < 0.005) { status = 'CTR rendah'; action = 'Perbaiki kreatif, judul, atau thumbnail.'; }
    else if (cpc != null && medCpc && cpc > medCpc * 2) { status = 'CPC mahal'; action = 'Cek bidding dan kata kunci.'; }
    return { ...c, roas, ctr, cpc, share, status, action };
  });
}
