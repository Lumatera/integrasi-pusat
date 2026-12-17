import { test, expect, vi } from 'vitest';
vi.mock('@/lib/access', () => ({ getMe: vi.fn(), canViewSub: vi.fn() }));
vi.mock('@/lib/modules', () => ({ findSub: vi.fn() }));
vi.mock('@/lib/visibility', () => ({ seesPii: vi.fn() }));
import { canBroadcast } from './node-adapter';

const u = (o: Partial<{ full: boolean; division: string | null; divisionRole: string | null; username: string }>) =>
  ({ full: false, division: 'crm', divisionRole: 'staff', username: 'x', ...o });

test('canBroadcast: akses penuh, leader CRM, dan staff Tri saja', () => {
  expect(canBroadcast(u({ full: true, division: null }))).toBe(true);
  expect(canBroadcast(u({ divisionRole: 'leader' }))).toBe(true);
  expect(canBroadcast(u({ username: 'Tri' }))).toBe(true);
  expect(canBroadcast(u({ username: 'andi' }))).toBe(false);
  expect(canBroadcast(u({ username: 'tri', division: 'live' }))).toBe(false);
});
