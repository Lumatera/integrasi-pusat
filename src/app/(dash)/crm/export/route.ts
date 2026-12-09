import { getMe, canViewSub } from '@/lib/access';
import { findSub } from '@/lib/modules';
import { crmCommission } from '@/lib/crm-commission';
import { loadCrmMonth } from '../_data';

// Hasil perhitungan Komisi CS satu periode sebagai CSV (dibuka di Excel/Sheets)
export async function GET(req: Request) {
  const me = await getMe();
  const f = findSub('crm', 'komisi')!;
  if (!me || !canViewSub(me, f.mod, f.sub)) return new Response('Tidak diizinkan', { status: 403 });
  const month = new URL(req.url).searchParams.get('bulan') ?? '';
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response('Bulan tidak valid', { status: 400 });
  const { d, lock } = await loadCrmMonth(month);
  const c = crmCommission(d);
  const t = c.team;

  // Cegah formula injection di Excel/Sheets: nilai teks yang diawali = + - @ tab/CR diberi tanda kutip tunggal
  const esc = (v: unknown) => {
    if (v == null) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    const s = /^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v);
    return /[",\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const row = (...vals: unknown[]) => vals.map(esc).join(',');
  const pctv = (v: number | null) => (v == null ? null : Math.round(v * 10000) / 100);

  const lines = [
    row('Komisi CS CRM', month),
    row('Status', lock ? `Terkunci oleh ${lock.locked_by ?? '-'} pada ${lock.locked_at}` : `Belum dikunci (data live, diunduh ${new Date().toISOString()})`),
    row('Omzet tim', t.omzet), row('Omzet tim bulan lalu', t.omzetPrev), row('Target tim', t.target), row('Capaian (%)', pctv(t.capaian)),
    row('Lead baru tim', t.leads), row('Closing unik', t.closing), row('Conversion tim (%)', pctv(t.conv)), row('Pengali poin', t.pengali),
    '',
    row('CS', 'Pesanan', 'Pesanan COD', 'Omzet valid', 'Omzet bulan lalu', 'Growth (%)', 'Poin', 'Lead baru', 'Outbound', 'Pelanggaran', 'Komplain',
      'Kelayakan', 'Tarif (%)', 'Komisi omzet', 'Bonus conversion', 'Bonus growth', 'Komisi bruto', 'PPh 21 (5%)', 'Komisi bersih', 'Alasan tidak lolos', 'Catatan pemeriksaan'),
    ...c.rows.map((r) => row(r.name, r.orders, r.codOrders, r.omzet, r.omzetPrev, pctv(r.growth), r.poin, r.leads, r.outbound, r.pelanggaran ? 'Ya' : 'Tidak', r.komplain ? 'Ya' : 'Tidak',
      r.lolos ? 'Lolos' : 'Tidak lolos', pctv(r.tarif), r.komisiOmzet, r.bonusConversion, r.bonusGrowth, r.bruto, r.pph, r.bersih, r.ket, r.catatan)),
    row(`${c.leader.name} (leader)`, '', '', t.omzet, t.omzetPrev, pctv(c.leader.growth), Math.round(c.leader.avgPoin), '', '', '', '',
      `Capaian ${pctv(t.capaian) ?? '-'}%`, pctv(c.leader.tarif), c.leader.komisiOmzet, c.leader.bonusConversion, c.leader.bonusGrowth, c.leader.bruto, c.leader.pph, c.leader.bersih, '', 'Poin = rata-rata poin CS ber-omzet'),
    row('TOTAL', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', c.totalBruto, c.totalPph, c.totalPayout),
  ];
  return new Response('﻿' + lines.join('\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="komisi-cs-${month}${lock ? '-terkunci' : '-draf'}.csv"`, 'cache-control': 'no-store' },
  });
}
