// Bentuk body /admin/mp-write untuk aksi Shopee Video. Aturan dari dokumen v2.video.edit_video_info:
// caption ≤ 150 karakter, produk ≤ 6, cover harus salah satu frame dari get_cover_list,
// jadwal posting 15 menit – 30 hari dari sekarang (milidetik).
export const CAPTION_MAX = 150;
export const ITEMS_MAX = 6;
const MIN_AHEAD_MS = 15 * 60e3;
const MAX_AHEAD_MS = 30 * 86400e3;

export interface DraftInput {
  videoUploadId: string;
  caption: string;
  cover: string;
  covers: string[];
  itemIds: string[];
  duet: boolean;
  stitch: boolean;
  aigc: boolean;
  /** Nilai input datetime-local (jam WIB), kosong = posting saat tombol Posting ditekan. */
  scheduleAt: string;
  now: number;
}

type Body = { action: string; params: Record<string, unknown> };

/** Jam WIB dari input datetime-local ("2026-12-17T10:00") → milidetik UTC; null bila tidak valid. */
export function wibToMs(v: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const ms = Date.parse(`${v}:00+07:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function buildEditInfo(i: DraftInput): Body | { error: string } {
  const caption = i.caption.trim();
  if (caption.length > CAPTION_MAX) return { error: `Caption maksimal ${CAPTION_MAX} karakter (sekarang ${caption.length}).` };
  if (!i.covers.includes(i.cover)) return { error: 'Pilih salah satu cover dari frame video.' };
  const ids = [...new Set(i.itemIds.filter(Boolean))];
  if (ids.length > ITEMS_MAX) return { error: `Produk maksimal ${ITEMS_MAX} (dipilih ${ids.length}).` };
  if (ids.some((x) => !/^\d{1,15}$/.test(x))) return { error: 'ID produk tidak valid.' };
  let scheduled: { scheduled_post: boolean; scheduled_post_time?: number } = { scheduled_post: false };
  if (i.scheduleAt) {
    const ms = wibToMs(i.scheduleAt);
    if (ms === null) return { error: 'Format jadwal tidak valid.' };
    if (ms < i.now + MIN_AHEAD_MS || ms > i.now + MAX_AHEAD_MS) return { error: 'Jadwal posting harus 15 menit sampai 30 hari dari sekarang.' };
    scheduled = { scheduled_post: true, scheduled_post_time: ms };
  }
  return {
    action: 'shopee.video.edit',
    params: {
      video_upload_list: [{
        video_upload_id: i.videoUploadId,
        ...(caption ? { caption } : {}),
        cover_image_url: i.cover,
        item_info: ids.map((id) => ({ item_id: Number(id) })),
        allow_info: { allow_duet: i.duet, allow_stitch: i.stitch },
        scheduled_info: scheduled,
      }],
      aigc_label: i.aigc,
    },
  };
}

export function buildPost(videoUploadId: string): Body {
  return { action: 'shopee.video.post', params: { video_upload_id_list: [videoUploadId] } };
}

/** Draf dihapus lewat video_upload_id, video yang sudah tayang lewat post_id (Shopee menolak keduanya sekaligus). */
export function buildDelete(row: { video_upload_id: string; post_id: string | null }): Body {
  return row.post_id
    ? { action: 'shopee.video.delete', params: { post_id_list: [row.post_id] } }
    : { action: 'shopee.video.delete', params: { video_upload_id_list: [row.video_upload_id] } };
}
