import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db } from './db';
import { getSession } from './auth';
import { MODULES, findSub, type Module, type SubModule } from './modules';

export interface Me {
  id: string; username: string; role: 'developer' | 'superadmin' | 'member';
  division: string | null; divisionRole: 'leader' | 'staff' | null; full: boolean; modules: Set<string>;
}

// Data akun + modul divisi, dibaca sekali per request.
export const getMe = cache(async (): Promise<Me | null> => {
  const s = await getSession();
  if (!s) return null;
  const { data: u } = await db().from('admin_users').select('id, username, role, division, division_role').eq('id', s.adminId).maybeSingle();
  if (!u) return null;
  const full = u.role === 'developer' || u.role === 'superadmin';
  let modules = new Set<string>();
  if (!full && u.division) {
    const { data } = await db().from('division_modules').select('module').eq('division', u.division);
    modules = new Set((data ?? []).map((r) => String(r.module)));
  }
  return { id: u.id, username: u.username, role: u.role, division: u.division, divisionRole: u.division_role, full, modules };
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
