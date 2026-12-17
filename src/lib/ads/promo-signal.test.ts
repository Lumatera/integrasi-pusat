import { describe, expect, it } from 'vitest';
import { promoSignal } from './promo-signal';

describe('promoSignal', () => {
  it('voucher hampir habis', () => {
    expect(promoSignal('voucher', { current_usage: 95, usage_quantity: 100 }, { gmv: 1, orders: 1 }, { gmv: 1, orders: 1 }, 5, 0.3).title).toMatch(/Hampir habis/);
  });
  it('voucher kurang terpakai setelah setengah periode', () => {
    expect(promoSignal('voucher', { current_usage: 2, usage_quantity: 100 }, { gmv: 1, orders: 1 }, { gmv: 1, orders: 1 }, 5, 0.6).tone).toBe('neg');
  });
  it('indikasi toko naik', () => {
    expect(promoSignal('discount', null, { gmv: 120, orders: 12 }, { gmv: 100, orders: 10 }, 24, 0.5).tone).toBe('pos');
  });
  it('belum berjalan', () => {
    expect(promoSignal('discount', null, null, null, 0, 0).title).toBe('Belum berjalan');
  });
});
