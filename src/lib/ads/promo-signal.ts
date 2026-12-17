// Sinyal promo untuk modal Performa Detail (Kelola Promo & Iklan). Hanya angka yang diberi API + indikasi toko.
// Bukan atribusi: data order tidak menyimpan promo yang dipakai pembeli.

export type PromoSignal = { tone: 'pos' | 'neg' | 'muted' | ''; title: string; lines: string[] };
type Win = { gmv: number; orders: number } | null;

const pct = (c: number, p: number) => (p > 0 ? ((c - p) / p) * 100 : null);
const p0 = (v: number | null) => (v === null ? 'N/A' : `${v > 0 ? '+' : ''}${Math.round(v)}%`);

/** elapsed = porsi periode promo yang sudah lewat (0–1). */
export function promoSignal(kind: string, raw: Record<string, unknown> | null, during: Win, before: Win, hours: number | null, elapsed: number): PromoSignal {
  const lines: string[] = [];
  let tone: PromoSignal['tone'] = '';
  let title = 'Pantau';

  if (kind === 'voucher' && raw) {
    const used = Number(raw.current_usage), quota = Number(raw.usage_quantity);
    if (Number.isFinite(used) && quota > 0) {
      const rate = (used / quota) * 100;
      lines.push(`Voucher terpakai ${used.toLocaleString('id-ID')} dari kuota ${quota.toLocaleString('id-ID')} (${Math.round(rate)}%).`);
      if (rate >= 90) { tone = 'pos'; title = 'Hampir habis, pertimbangkan tambah kuota'; }
      else if (elapsed >= 0.5 && rate < 10) { tone = 'neg'; title = 'Kurang terpakai, pertimbangkan ubah atau akhiri'; }
    }
  }
  if (kind === 'flash_sale' && raw) {
    const clicks = Number(raw.click_count), remind = Number(raw.remindme_count), items = Number(raw.enabled_item_count ?? raw.item_count);
    lines.push(`Flash sale: ${Number.isFinite(items) ? items : 'N/A'} item aktif · ${Number.isFinite(clicks) ? clicks.toLocaleString('id-ID') : 'N/A'} klik · ${Number.isFinite(remind) ? remind.toLocaleString('id-ID') : 'N/A'} pengingat.`);
  }
  if (during && before && hours && hours >= 1) {
    const g = pct(during.gmv, before.gmv), o = pct(during.orders, before.orders);
    lines.push(`Indikasi toko: omzet ${p0(g)}, order ${p0(o)} selama ${hours} jam promo dibanding ${hours} jam sebelum promo (seluruh toko di platform ini, bukan khusus promo).`);
    if (title === 'Pantau' && g !== null) {
      if (g >= 10) { tone = 'pos'; title = 'Pertahankan, penjualan toko naik'; }
      else if (g <= -10) { tone = 'neg'; title = 'Penjualan toko turun selama promo, cek ulang'; }
    }
  } else {
    lines.push('Promo belum berjalan, indikasi penjualan muncul setelah promo mulai.');
    tone = 'muted'; title = 'Belum berjalan';
  }
  return { tone, title, lines };
}
