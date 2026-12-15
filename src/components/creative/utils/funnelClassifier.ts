import type { VideoRecord } from '../types/dashboard';

// Tag funnel otomatis berbasis keyword (tahap awal).
// Urutan aturan: BOFU (sinyal beli) → MOFU (menyebut produk) → Perlu Review (angle produk tanpa bukti teks) → TOFU.

export type FunnelStage = 'TOFU' | 'MOFU' | 'BOFU' | 'Perlu Review';

export const FUNNEL_STAGES: FunnelStage[] = ['TOFU', 'MOFU', 'BOFU', 'Perlu Review'];

export type FunnelSource = 'manual' | 'ai' | 'otomatis';

export interface FunnelClassification {
  stage: FunnelStage;
  reason: string;
  source: FunnelSource;
}

// Sinyal ajakan beli, promo, atau checkout.
const PURCHASE_PATTERN =
  /checkout|keranjang|promo|harga|diskon|voucher|bundl|paket|borong|beli|buruan|buru\b|stok|ongkir|gratis|murah|\bcod\b|order|nyesel|last promo/i;

// Nama produk / SKU awal dari brief.
const PRODUCT_PATTERN =
  /dominant|signature|\b925\b|s effect|side effect|black catalog|pro player|fiore|duo elite|twinpack/i;

// CTA type yang sudah menandakan ajakan beli.
const PURCHASE_CTAS = new Set<string>([
  'Urgency / Promo',
  'Bundle Offer',
  'Keranjang Kuning Direct',
]);

const PRODUCT_CTA = 'Product-Focused';
const SOFT_CTA = 'Soft Engagement';

// Caption dibersihkan dari @mention dan #hashtag supaya tidak salah cocok.
function cleanCaption(...parts: string[]): string {
  return parts
    .join(' ')
    .replace(/@\S+/g, ' ')
    .replace(/#\S+/g, ' ');
}

export function classifyFunnel(
  video: Pick<VideoRecord, 'title' | 'hookOpening' | 'cta'> &
    Partial<Pick<VideoRecord, 'funnelTag' | 'funnelSource' | 'funnelReason'>>
): FunnelClassification {
  // Koreksi manual dan tag AI menang atas tagger keyword.
  if (video.funnelTag && (FUNNEL_STAGES as string[]).includes(video.funnelTag)) {
    const source: FunnelSource = video.funnelSource === 'manual' ? 'manual' : 'ai';
    return {
      stage: video.funnelTag as FunnelStage,
      reason: video.funnelReason || (source === 'manual' ? 'Dikoreksi tim' : 'Hasil analisis AI'),
      source,
    };
  }
  const text = cleanCaption(video.title, video.hookOpening ?? '');
  const hasPurchaseText = PURCHASE_PATTERN.test(text);
  const hasPurchaseCta = PURCHASE_CTAS.has(video.cta);

  // Konflik: teks berisi ajakan beli, tapi CTA-nya soft engagement.
  if (hasPurchaseText && video.cta === SOFT_CTA) {
    return { stage: 'Perlu Review', reason: 'Teks ajakan beli, tapi CTA soft engagement', source: 'otomatis' };
  }

  if (hasPurchaseText || hasPurchaseCta) {
    return {
      stage: 'BOFU',
      reason: hasPurchaseText ? 'Ada kata promo atau checkout' : 'CTA promo / bundle',
      source: 'otomatis',
    };
  }

  if (PRODUCT_PATTERN.test(text)) {
    return { stage: 'MOFU', reason: 'Menyebut nama produk', source: 'otomatis' };
  }

  if (video.cta === PRODUCT_CTA) {
    return { stage: 'MOFU', reason: 'CTA produk, membantu memilih', source: 'otomatis' };
  }

  return { stage: 'TOFU', reason: 'Tidak ada sinyal produk atau promo', source: 'otomatis' };
}
