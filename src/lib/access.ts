import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db } from './db';
import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from './auth';
import { MODULES, NAV_GROUPS, findSub, type Module, type SubModule } from './modules';

export interface Me {
  id: string; username: string; role: 'developer' | 'superadmin' | 'ceo' | 'member';
  // ceo: lihat semua data bisnis + Sistem hanya baca (aturan lengkap di src/lib/visibility.ts)
  division: string | null; divisionRole: 'leader' | 'staff' | null; full: boolean; ceo: boolean; modules: Set<string>;
  shops: { id: string; label: string; shop_id: string | null }[];
  hostCode: string | null; crmUserId: number | null; unread: number;
  pendingSignups: number;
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
  // Akun host (portal Saya): tanpa akses penuh dan tanpa modul divisi, di semua lapisan
  const isHost = !!u.host_code;
  const full = !isHost && (u.role === 'developer' || u.role === 'superadmin');
  const ceo = !isHost && u.role === 'ceo';
  return {
    id: u.id, username: u.username, role: u.role, division: u.division, divisionRole: u.division_role, full, ceo,
    modules: new Set(full || ceo || isHost ? [] : (data.modules as string[])), shops: isHost ? [] : data.shops ?? [],
    hostCode: u.host_code ?? null, crmUserId: u.crm_user_id ?? null, unread: Number(data.unread ?? 0),
    pendingSignups: Number(data.pending_signups ?? 0),
  };
});

export function canViewSub(me: Me, mod: Module, sub: SubModule): boolean {
  // Akun host hanya membuka portal "Saya"; akun lain tidak melihat portal di menu
  if (me.hostCode) return !!mod.hostOnly;
  if (mod.hostOnly) return false;
  if (me.full || me.ceo) return true;   // CEO juga membuka modul akses penuh (Sistem, Wild) — hanya baca
  if (mod.fullOnly) return false;
  // Staff divisi lain tidak melihat modul milik divisi tertentu (mis. Ads: spend iklan seluruh toko)
  if (mod.staffOwners && me.divisionRole !== 'leader' && !mod.staffOwners.includes(me.division ?? '')) return false;
  // Izin per sub-halaman ("modul:sub"), mis. divisi Reviewer Shopee yang hanya boleh membuka Marketplace › Video
  if (me.modules.has(`${mod.key}:${sub.key}`)) return true;
  if (!me.modules.has(mod.key)) return false;
  return !sub.leaderOnly || me.divisionRole === 'leader';
}

// Boleh melihat angka iklan (spend/omzet campaign) di halaman lain, mis. Kelola Promo & Iklan:
// sama dengan aturan modul Ads (staff divisi di luar staffOwners tidak melihat, akun host tidak).
export function seesAdsData(me: Me): boolean {
  if (me.hostCode) return false;
  if (me.full || me.ceo) return true;
  const mod = MODULES.find((m) => m.key === 'ads');
  if (!mod || !me.modules.has('ads')) return false;
  return !(mod.staffOwners && me.divisionRole !== 'leader' && !mod.staffOwners.includes(me.division ?? ''));
}

// Boleh membuka sub-halaman tertentu (versi tanpa redirect, untuk server action).
export function canViewPage(me: Me, moduleKey: string, subKey: string): boolean {
  const f = findSub(moduleKey, subKey);
  return !!f && canViewSub(me, f.mod, f.sub);
}

// Ubah data di modul: akun akses penuh, atau leader divisi yang punya modul tersebut.
export function canEditModule(me: Me, moduleKey: string): boolean {
  if (me.hostCode) return false;
  if (me.full) return true;
  const mod = MODULES.find((m) => m.key === moduleKey);
  if (me.ceo) return !!mod && !mod.fullOnly;   // CEO: ubah data bisnis, Sistem tetap hanya baca
  return !!mod && !mod.fullOnly && me.modules.has(moduleKey) && me.divisionRole === 'leader';
}

// Menu samping: susunan dari NAV_GROUPS, tiap item disaring dengan akses modul aslinya.
export function visibleTree(me: Me): { key: string; label: string; subs: SubModule[] }[] {
  return NAV_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    subs: g.items.flatMap(([mk, sk]) => {
      const hit = findSub(mk, sk);
      return hit && canViewSub(me, hit.mod, hit.sub) ? [hit.sub] : [];
    }),
  })).filter((g) => g.subs.length);
}

export function firstHref(me: Me): string | null {
  return visibleTree(me)[0]?.subs[0]?.href ?? null;
}

// Dipanggil di awal setiap halaman (sebelum data dibaca). Tanpa akses: diarahkan ke halaman pertama yang boleh dibuka.
export async function requirePage(moduleKey: string, subKey: string): Promise<Me> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.hostCode && moduleKey !== 'saya') redirect('/saya');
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

// Portal host: akun host melihat datanya sendiri. Akun akses penuh dan leader Live boleh melihat portal
// seorang host lewat ?sebagai=KODE (pratinjau, hanya baca).
export async function requireHost(sp?: Record<string, string | string[] | undefined>): Promise<{ me: Me; host: string; preview: boolean }> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.hostCode) return { me, host: me.hostCode, preview: false };
  const as = typeof sp?.sebagai === 'string' ? sp.sebagai.toUpperCase() : '';
  const leader = me.full || (me.modules.has('live') && me.divisionRole === 'leader');
  if (leader && /^[A-Z0-9_]{2,20}$/.test(as)) return { me, host: as, preview: true };
  redirect(leader ? '/live/pengaturan#akun-host' : '/akses?dari=%2Fsaya');
}
