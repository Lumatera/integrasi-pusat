import { test, expect } from 'vitest';
import { validIso, parseFilters } from './filters';
test('validIso', () => {
  expect(['2026-12-17','2024-02-29'].map(validIso)).toEqual([true,true]);
  expect(['2026-13-45','2026-02-30','2025-02-29','1999-01-01','abc',undefined].map(validIso)).toEqual([false,false,false,false,false,false]);
  const f = parseFilters({ preset: 'custom', from: '2026-13-45', to: '2026-12-01' });
  expect(f.preset).toBe('7d');
  expect(parseFilters({ preset: 'custom', from: '2026-12-10', to: '2026-12-01' })).toMatchObject({ from: '2026-12-01', to: '2026-12-10', preset: 'custom' });
});
