import { NextResponse } from 'next/server';
import { getMe } from '@/lib/access';
import { edge } from '@/lib/edge';

// Uji izin endpoint tulis marketplace (tidak mengubah apa pun). Hanya akun akses penuh.
export async function POST() {
  const me = await getMe();
  if (!me?.full) return NextResponse.json({ error: 'Hanya akses penuh' }, { status: 403 });
  try {
    return NextResponse.json(await edge('/admin/mp-write/probe', { method: 'POST', body: {} }));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
