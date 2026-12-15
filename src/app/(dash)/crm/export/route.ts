import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { db } from '@/lib/db';
import { renderCrmPdf, type Signer } from '@/lib/crm-pdf';
import { loadCrmMonth } from '../_data';

// Hasil perhitungan Komisi CS satu periode sebagai PDF "Review Tim".
// Nama penandatangan (Pembuat, Review CRM, Approval CEO, Eksekusi payment) dibaca dari ops_settings
// key 'crm_report_signers' agar tidak tersimpan di kode.
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('crm', 'komisi')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const [{ d, lock }, { data: cfg }] = await Promise.all([
    loadCrmMonth(month),
    db().from('ops_settings').select('value').eq('key', 'crm_report_signers').maybeSingle(),
  ]);
  const signers = (Array.isArray(cfg?.value) ? cfg.value : []) as Signer[];
  const pdf = await renderCrmPdf({ month, d, lock, signers });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="Hasil-Perhitungan-Komisi-CRM-${month}${lock ? '' : '-draf'}.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
