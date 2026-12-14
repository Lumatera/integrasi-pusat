import { describe, expect, it } from 'vitest';
import { MODULES, NAV_GROUPS, findSub } from './modules';

// Menu samping dibangun dari NAV_GROUPS. Sub-modul yang lupa didaftarkan di sini
// tidak muncul di menu walaupun aksesnya ada, jadi setiap sub harus terdaftar tepat sekali.
describe('NAV_GROUPS', () => {
  const listed = NAV_GROUPS.flatMap((g) => g.items.map(([m, s]) => `${m}:${s}`));

  it('setiap item menunjuk sub-modul yang ada di MODULES', () => {
    for (const key of listed) {
      const [m, s] = key.split(':');
      expect(findSub(m, s), key).not.toBeNull();
    }
  });

  it('setiap sub-modul di MODULES muncul tepat satu kali', () => {
    const all = MODULES.flatMap((m) => m.subs.map((s) => `${m.key}:${s.key}`));
    expect([...listed].sort()).toEqual([...all].sort());
  });

  it('kunci grup unik', () => {
    const keys = NAV_GROUPS.map((g) => g.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
