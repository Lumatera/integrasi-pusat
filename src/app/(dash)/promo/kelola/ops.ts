// Aksi tulis marketplace dari halaman "Kelola Promo & Iklan".
// Browser hanya mengirim nama aksi + ID target (+ budget). Body API dibentuk di sini (server), jadi
// form tidak bisa menyelipkan parameter lain ke Shopee/TikTok. Edge Function memeriksa allowlist lagi.

export type Op =
  | 'voucher_end' | 'voucher_delete'
  | 'discount_end' | 'discount_delete'
  | 'flash_enable' | 'flash_disable' | 'flash_delete'
  | 'tt_deactivate'
  | 'ttads_enable' | 'ttads_disable' | 'ttads_budget'
  | 'sp_pause' | 'sp_resume' | 'sp_budget';

export type OpDef = { mod: 'promo' | 'ads'; label: string; danger?: boolean; confirm: string };

export const OPS: Record<Op, OpDef> = {
  voucher_end: { mod: 'promo', label: 'Akhiri', danger: true, confirm: 'Akhiri voucher ini sekarang? Pembeli tidak bisa memakainya lagi.' },
  voucher_delete: { mod: 'promo', label: 'Hapus', danger: true, confirm: 'Hapus voucher yang belum mulai ini?' },
  discount_end: { mod: 'promo', label: 'Akhiri', danger: true, confirm: 'Akhiri diskon ini sekarang? Harga produk kembali normal.' },
  discount_delete: { mod: 'promo', label: 'Hapus', danger: true, confirm: 'Hapus diskon yang belum mulai ini?' },
  flash_enable: { mod: 'promo', label: 'Aktifkan', confirm: 'Aktifkan flash sale ini?' },
  flash_disable: { mod: 'promo', label: 'Matikan', danger: true, confirm: 'Matikan flash sale ini?' },
  flash_delete: { mod: 'promo', label: 'Hapus', danger: true, confirm: 'Hapus flash sale yang belum mulai ini?' },
  tt_deactivate: { mod: 'promo', label: 'Nonaktifkan', danger: true, confirm: 'Nonaktifkan promo TikTok Shop ini? Promo yang dinonaktifkan tidak bisa diaktifkan lagi.' },
  ttads_enable: { mod: 'ads', label: 'Nyalakan', confirm: 'Nyalakan campaign TikTok Ads ini? Budget akan mulai terpakai.' },
  ttads_disable: { mod: 'ads', label: 'Jeda', danger: true, confirm: 'Jeda campaign TikTok Ads ini?' },
  ttads_budget: { mod: 'ads', label: 'Ubah budget', confirm: 'Ubah budget campaign TikTok Ads ini?' },
  sp_pause: { mod: 'ads', label: 'Jeda', danger: true, confirm: 'Jeda iklan Shopee ini?' },
  sp_resume: { mod: 'ads', label: 'Lanjutkan', confirm: 'Lanjutkan iklan Shopee ini? Budget akan mulai terpakai.' },
  sp_budget: { mod: 'ads', label: 'Ubah budget', confirm: 'Ubah budget harian iklan Shopee ini?' },
};

export const isOp = (v: unknown): v is Op => typeof v === 'string' && v in OPS;

export type MpWriteBody = { action: string; params: Record<string, unknown>; id?: string };

const DIGITS = /^\d{1,25}$/;
const BUDGET_MIN = 5000;      // batas bawah wajar budget (Rp)
const BUDGET_MAX = 100_000_000;

/** Bentuk body /admin/mp-write untuk satu aksi. target = ID promo/campaign; account = advertiser TikTok Ads. */
export function buildMpWrite(op: Op, target: string, opts: { account?: string; budget?: number; ref?: string } = {}): MpWriteBody | { error: string } {
  if (!DIGITS.test(target)) return { error: 'ID tidak valid.' };
  const n = Number(target);
  const needBudget = op === 'ttads_budget' || op === 'sp_budget';
  if (needBudget) {
    const b = opts.budget ?? NaN;
    if (!Number.isFinite(b) || b < BUDGET_MIN || b > BUDGET_MAX) return { error: `Budget harus antara Rp${BUDGET_MIN.toLocaleString('id-ID')} dan Rp${BUDGET_MAX.toLocaleString('id-ID')}.` };
  }
  if (op.startsWith('ttads_') && !DIGITS.test(opts.account ?? '')) return { error: 'Akun iklan tidak valid.' };
  switch (op) {
    case 'voucher_end': return { action: 'shopee.voucher.end', params: { voucher_id: n } };
    case 'voucher_delete': return { action: 'shopee.voucher.delete', params: { voucher_id: n } };
    case 'discount_end': return { action: 'shopee.discount.end', params: { discount_id: n } };
    case 'discount_delete': return { action: 'shopee.discount.delete', params: { discount_id: n } };
    case 'flash_enable': return { action: 'shopee.flash_sale.update', params: { flash_sale_id: n, status: 1 } };
    case 'flash_disable': return { action: 'shopee.flash_sale.update', params: { flash_sale_id: n, status: 2 } };
    case 'flash_delete': return { action: 'shopee.flash_sale.delete', params: { flash_sale_id: n } };
    case 'tt_deactivate': return { action: 'tiktok.activity.deactivate', params: {}, id: target };
    case 'ttads_enable':
    case 'ttads_disable':
      return { action: 'ttads.campaign.status', params: { advertiser_id: opts.account, campaign_ids: [target], operation_status: op === 'ttads_enable' ? 'ENABLE' : 'DISABLE' } };
    case 'ttads_budget': return { action: 'ttads.campaign.update', params: { advertiser_id: opts.account, campaign_id: target, budget: opts.budget } };
    case 'sp_pause':
    case 'sp_resume':
    case 'sp_budget': {
      // reference_id: kunci idempoten Shopee, satu per permintaan
      const base = { reference_id: opts.ref ?? crypto.randomUUID(), campaign_id: n };
      if (op === 'sp_budget') return { action: 'shopee.ads.edit_manual', params: { ...base, edit_action: 'change_budget', budget: opts.budget } };
      return { action: 'shopee.ads.edit_manual', params: { ...base, edit_action: op === 'sp_pause' ? 'pause' : 'resume' } };
    }
  }
}

/**
 * Aksi yang ditawarkan untuk satu promo marketplace, menurut platform, jenis, dan statusnya
 * (state dari dash_promo: 'akan datang' | 'berjalan' | 'selesai' | 'nonaktif').
 */
export function promoOps(platform: string, kind: string, state: string): Op[] {
  // TODO(human)
  void platform; void kind; void state;
  return [];
}
