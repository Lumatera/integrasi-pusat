import { describe, expect, it } from 'vitest';
import { buildMpWrite } from './ops';

describe('buildMpWrite', () => {
  it('voucher Shopee memakai voucher_id angka', () => {
    expect(buildMpWrite('voucher_end', '123456')).toEqual({ action: 'shopee.voucher.end', params: { voucher_id: 123456 } });
  });
  it('promo TikTok mengirim ID lewat path, body kosong', () => {
    expect(buildMpWrite('tt_deactivate', '7400000000000000001')).toEqual({ action: 'tiktok.activity.deactivate', params: {}, id: '7400000000000000001' });
  });
  it('ID TikTok besar tetap string (tidak kehilangan presisi)', () => {
    const r = buildMpWrite('ttads_disable', '1884167278408866123', { account: '7434143001812926481' });
    expect(r).toMatchObject({ params: { campaign_ids: ['1884167278408866123'], operation_status: 'DISABLE', advertiser_id: '7434143001812926481' } });
  });
  it('menolak ID yang bukan angka', () => {
    expect(buildMpWrite('voucher_end', '12; drop')).toHaveProperty('error');
    expect(buildMpWrite('tt_deactivate', '../1')).toHaveProperty('error');
  });
  it('aksi TikTok Ads wajib akun iklan', () => {
    expect(buildMpWrite('ttads_enable', '1')).toHaveProperty('error');
  });
  it('budget harus di rentang wajar', () => {
    expect(buildMpWrite('sp_budget', '1', { budget: 100 })).toHaveProperty('error');
    expect(buildMpWrite('ttads_budget', '1', { account: '2' })).toHaveProperty('error');
    expect(buildMpWrite('sp_budget', '315886606', { budget: 50000, ref: 'r1' })).toEqual({
      action: 'shopee.ads.edit_manual', params: { reference_id: 'r1', campaign_id: 315886606, edit_action: 'change_budget', budget: 50000 },
    });
  });
});
