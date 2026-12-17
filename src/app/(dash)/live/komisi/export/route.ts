import { getMe, canViewSub, canEditModule } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { renderLivePdf } from '@/lib/live-pdf';
import { loadLiveMonthFinal } from '../../_lib/data';

// Hasil perhitungan Komisi Live satu bulan sebagai PDF: "Final" bila bulan sudah dikunci (salinan saat dikunci),
// selain itu draf dari data live. Nomor rekening lengkap hanya untuk editor Live; CEO dan peninjau melihat tersamar.
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('live', 'komisi')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const { d, lock, payees } = await loadLiveMonthFinal(month);
  const mask = me.ceo || !canEditModule(me, 'live');
  const pdf = await renderLivePdf({ month, d, lock, payees, mask });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="Hasil-Perhitungan-Komisi-Live-${month}${lock ? '-final' : '-draf'}.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
