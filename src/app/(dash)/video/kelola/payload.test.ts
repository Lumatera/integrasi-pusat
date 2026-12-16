import { describe, expect, it } from 'vitest';
import { buildDelete, buildEditInfo, wibToMs, type DraftInput } from './payload';

const now = Date.parse('2026-12-16T03:00:00Z'); // 10.00 WIB
const base: DraftInput = {
  videoUploadId: 'sg-1', caption: 'Parfum baru', cover: 'https://c/1.jpg', covers: ['https://c/1.jpg', 'https://c/2.jpg'],
  itemIds: ['123', '456'], duet: false, stitch: true, aigc: false, scheduleAt: '', now,
};

describe('buildEditInfo', () => {
  it('membentuk body edit_video_info tanpa jadwal', () => {
    const r = buildEditInfo(base);
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    const v = (r.params.video_upload_list as Record<string, unknown>[])[0];
    expect(r.action).toBe('shopee.video.edit');
    expect(v.item_info).toEqual([{ item_id: 123 }, { item_id: 456 }]);
    expect(v.scheduled_info).toEqual({ scheduled_post: false });
    expect(v.allow_info).toEqual({ allow_duet: false, allow_stitch: true });
  });

  it('menolak caption > 150, produk > 6, dan cover di luar daftar frame', () => {
    expect(buildEditInfo({ ...base, caption: 'x'.repeat(151) })).toHaveProperty('error');
    expect(buildEditInfo({ ...base, itemIds: ['1', '2', '3', '4', '5', '6', '7'] })).toHaveProperty('error');
    expect(buildEditInfo({ ...base, cover: 'https://lain/x.jpg' })).toHaveProperty('error');
  });

  it('jadwal dibaca sebagai jam WIB dan harus 15 menit – 30 hari ke depan', () => {
    expect(wibToMs('2026-12-16T10:30')).toBe(Date.parse('2026-12-16T03:30:00Z'));
    expect(buildEditInfo({ ...base, scheduleAt: '2026-12-16T10:10' })).toHaveProperty('error');
    expect(buildEditInfo({ ...base, scheduleAt: '2027-02-01T10:00' })).toHaveProperty('error');
    const r = buildEditInfo({ ...base, scheduleAt: '2026-12-16T10:30' });
    if ('error' in r) throw new Error(r.error);
    expect((r.params.video_upload_list as Record<string, unknown>[])[0].scheduled_info)
      .toEqual({ scheduled_post: true, scheduled_post_time: Date.parse('2026-12-16T03:30:00Z') });
  });
});

describe('buildDelete', () => {
  it('draf memakai video_upload_id, video tayang memakai post_id', () => {
    expect(buildDelete({ video_upload_id: 'sg-1', post_id: null }).params).toEqual({ video_upload_id_list: ['sg-1'] });
    expect(buildDelete({ video_upload_id: 'sg-1', post_id: '99' }).params).toEqual({ post_id_list: ['99'] });
  });
});
