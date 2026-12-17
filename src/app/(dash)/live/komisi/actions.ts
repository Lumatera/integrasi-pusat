'use server';

import { revalidatePath } from 'next/cache';
import { editGuard } from '@/lib/access';
import { db } from '@/lib/db';
import { loadLiveLock, loadLiveMonth } from '../_lib/data';

type State = { ok?: string; error?: string } | undefined;
const MONTH = /^\d{4}-\d{2}$/;

// Kunci & finalkan: salin data perhitungan bulan itu (dash_live_hosts) dan rekening penerima (live_payees),
// supaya halaman Komisi, PDF Final, dan portal host tidak berubah lagi walau data live bergeser.
// Pembayaran komisi diputuskan editor Live; CEO hanya melihat.
export async function lockLiveMonth(_: State, form: FormData): Promise<State> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (g.me.ceo) return { error: 'Finalisasi komisi dilakukan leader Live.' };
  const month = String(form.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Periode tidak valid.' };
  if (await loadLiveLock(month)) return { error: `Periode ${month} sudah dikunci.` };
  const [snapshot, pay] = await Promise.all([loadLiveMonth(month), db().from('live_payees').select('*')]);
  if (pay.error) return { error: 'Gagal membaca data rekening.' };
  const row = { month, snapshot, payees: pay.data ?? [], locked_by: g.me.username, locked_at: new Date().toISOString() };
  const { error } = await db().from('live_commission_locks').insert(row);
  if (error) return { error: 'Gagal mengunci periode.' };
  // Log tanpa rekening: nomor rekening tidak boleh masuk log
  await db().from('ops_action_log').insert({ action: 'live_commission_lock', source: 'manual', details: { month, locked_by: row.locked_by } });
  revalidatePath('/live/komisi');
  revalidatePath('/saya');
  return { ok: `Komisi Live ${month} dikunci. PDF Final siap diunduh.` };
}

export async function unlockLiveMonth(_: State, form: FormData): Promise<State> {
  const g = await editGuard('live'); if ('error' in g) return { error: g.error };
  if (g.me.ceo) return { error: 'Buka kunci komisi dilakukan leader Live.' };
  const month = String(form.get('month') ?? '');
  if (!MONTH.test(month)) return { error: 'Periode tidak valid.' };
  const old = await loadLiveLock(month);
  if (!old) return { error: `Periode ${month} tidak terkunci.` };
  const { error } = await db().from('live_commission_locks').delete().eq('month', month);
  if (error) return { error: 'Gagal membuka kunci.' };
  // Salinan perhitungan lama tetap ditelusuri di log; rekening sengaja tidak ikut dicatat
  await db().from('ops_action_log').insert({
    action: 'live_commission_unlock', source: 'manual',
    details: { month, by: g.me.username, previous: { locked_by: old.locked_by, locked_at: old.locked_at, snapshot: old.snapshot } },
  });
  revalidatePath('/live/komisi');
  revalidatePath('/saya');
  return { ok: `Kunci ${month} dibuka. Angka kembali mengikuti data terbaru.` };
}
