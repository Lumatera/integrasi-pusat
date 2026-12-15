import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { renderCrmPdf } from '@/lib/crm-pdf';
import { loadCrmBanks, loadCrmMonth } from '../_data';

// Hasil perhitungan Komisi CS satu periode sebagai PDF "Review Tim".
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('crm', 'komisi')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const { d, lock } = await loadCrmMonth(month);
  const banks = await loadCrmBanks();
  const pdf = await renderCrmPdf({ month, d, lock, banks });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="Hasil-Perhitungan-Komisi-CRM-${month}${lock ? '' : '-draf'}.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
