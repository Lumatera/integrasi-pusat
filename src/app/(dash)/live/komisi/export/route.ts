import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { db } from '@/lib/db';
import { renderLivePdf } from '@/lib/live-pdf';
import type { Signer } from '@/lib/pdf-kit';
import { loadLiveMonth } from '../../_lib/data';

// Hasil perhitungan Komisi Host satu bulan sebagai PDF "Review Tim".
// Penandatangan dibaca dari ops_settings key 'live_report_signers' agar nama dan email tidak tersimpan di kode.
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('live', 'komisi')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const [d, { data: cfg }] = await Promise.all([
    loadLiveMonth(month),
    db().from('ops_settings').select('value').eq('key', 'live_report_signers').maybeSingle(),
  ]);
  const signers = (Array.isArray(cfg?.value) ? cfg.value : []) as Signer[];
  const pdf = await renderLivePdf({ month, d, signers });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="Hasil-Perhitungan-Komisi-Host-${month}-draf.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
