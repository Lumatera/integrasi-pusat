import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db } from './db';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from './auth';
import { MODULES, findSub, type Module, type SubModule } from './modules';

export interface Me {
  id: string; username: string; role: 'developer' | 'superadmin' | 'member';
  division: string | null; divisionRole: 'leader' | 'staff' | null; full: boolean; modules: Set<string>;
  shops: { id: string; label: string; shop_id: string | null }[];
}

// Sesi + akun + modul divisi + daftar toko dalam SATU panggilan database, dibaca sekali per request.
export const getMe = cache(async (): Promise<Me | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const hash = createHash('sha256').update(token).digest('hex');
  const { data } = await db().rpc('app_context', { p_token_hash: hash });
  if (!data?.user) return null;
  const u = data.user;
  const full = u.role === 'developer' || u.role === 'superadmin';
  return {
    id: u.id, username: u.username, role: u.role, division: u.division, divisionRole: u.division_role, full,
    modules: new Set(full ? [] : (data.modules as string[])), shops: data.shops ?? [],
  };
});

export function canViewSub(me: Me, mod: Module, sub: SubModule): boolean {
  if (me.full) return true;
  if (mod.fullOnly || !me.modules.has(mod.key)) return false;
  return !sub.leaderOnly || me.divisionRole === 'leader';
}

// Ubah data di modul: akun akses penuh, atau leader divisi yang punya modul tersebut.
export function canEditModule(me: Me, moduleKey: string): boolean {
  if (me.full) return true;
  const mod = MODULES.find((m) => m.key === moduleKey);
  return !!mod && !mod.fullOnly && me.modules.has(moduleKey) && me.divisionRole === 'leader';
}

export function visibleTree(me: Me): { key: string; label: string; subs: SubModule[] }[] {
  return MODULES.map((m) => ({ key: m.key, label: m.label, subs: m.subs.filter((s) => canViewSub(me, m, s)) })).filter((m) => m.subs.length);
}

export function firstHref(me: Me): string | null {
  return visibleTree(me)[0]?.subs[0]?.href ?? null;
}

// Dipanggil di awal setiap halaman (sebelum data dibaca). Tanpa akses: diarahkan ke halaman pertama yang boleh dibuka.
export async function requirePage(moduleKey: string, subKey: string): Promise<Me> {
  const me = await getMe();
  if (!me) redirect('/login');
  const f = findSub(moduleKey, subKey);
  if (!f || !canViewSub(me, f.mod, f.sub)) redirect(`/akses?dari=${encodeURIComponent(f?.sub.href ?? '/')}`);
  return me;
}

// Untuk server action: kembalikan pesan error bila tidak boleh mengubah.
export async function editGuard(moduleKey: string): Promise<{ me: Me } | { error: string }> {
  const me = await getMe();
  if (!me) return { error: 'Sesi habis. Silakan masuk lagi.' };
  if (!canEditModule(me, moduleKey)) return { error: 'Akun kamu hanya bisa melihat modul ini. Perubahan hanya untuk leader divisi.' };
  return { me };
}
