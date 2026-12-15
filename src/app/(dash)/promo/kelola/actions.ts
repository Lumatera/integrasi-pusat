'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { edge } from '@/lib/edge';
import { buildMpWrite, isOp, OPS } from './ops';

type State = { ok?: string; error?: string } | undefined;

// Satu server action untuk semua tombol di halaman Kelola. Akses dicek dua kali:
// di sini (editGuard modul aksi) dan di Edge Function (leader + allowlist), lalu dicatat di mp_write_log.
export async function mpWriteAction(_: State, fd: FormData): Promise<State> {
  const op = fd.get('op');
  if (!isOp(op)) return { error: 'Aksi tidak dikenal.' };
  const g = await editGuard(OPS[op].mod);
  if ('error' in g) return { error: g.error };
  // Ubah iklan/promo di marketplace tetap tugas leader divisi; Edge Function juga menolak akun CEO.
  if (g.me.ceo) return { error: 'Akun CEO hanya melihat. Perubahan promo/iklan dilakukan leader divisi.' };
  const rawBudget = String(fd.get('budget') ?? '').replace(/[^\d]/g, '');
  const body = buildMpWrite(op, String(fd.get('target') ?? ''), {
    account: String(fd.get('account') ?? ''),
    budget: rawBudget ? Number(rawBudget) : undefined,
  });
  if ('error' in body) return body;
  try {
    const r = await edge<{ label?: string }>('/admin/mp-write', { method: 'POST', body: { ...body, confirm: true } });
    revalidatePath('/promo/kelola');
    revalidatePath('/promo');
    return { ok: `${r.label ?? 'Aksi'} berhasil.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
