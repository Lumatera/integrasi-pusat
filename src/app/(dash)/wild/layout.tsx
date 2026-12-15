import Link from 'next/link';
import { canEditModule, getMe } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { dateOnly, dateTime } from '@/lib/format';
import { recordDailyCheck } from './actions';

// Bar status di atas semua halaman Wild: tanggal data sales terakhir, status sinkron sheet, dan pemeriksaan harian.
export default async function WildLayout({ children }: LayoutProps<'/wild'>) {
  const me = await getMe();
  if (!me || me.hostCode || !(me.full || me.ceo || me.modules.has('wild'))) return children;   // halaman sendiri yang mengarahkan
  const sb = db();
  const today = todayWib();
  const [{ data: last }, { data: check }, { data: srcs }] = await Promise.all([
    sb.from('ws_sales_lines').select('order_date').order('order_date', { ascending: false }).limit(1),
    sb.from('ws_daily_checks').select('checked_by, checked_at, sales_ok, sheets_ok, finance_ok, note').eq('check_date', today).maybeSingle(),
    sb.from('ws_sheet_sources').select('label, last_status').eq('enabled', true),
  ]);
  const errs = (srcs ?? []).filter((s) => s.last_status === 'error');
  const canEdit = canEditModule(me, 'wild');
  return (
    <>
      <section className="panel no-print" style={{ padding: '10px 16px' }}>
        <div className="row" style={{ gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <span>Report sales sampai <b>{last?.[0]?.order_date ? dateOnly(last[0].order_date) : '–'}</b></span>
          <span className="muted">·</span>
          <span>{errs.length ? <span className="neg">{errs.length} sumber sheet gagal disinkron</span> : 'Sumber sheet sinkron'} · <Link href="/wild/rekonsiliasi?tab=input">lihat sumber</Link></span>
          <span className="muted">·</span>
          {check ? (
            <span title={check.note ?? undefined}>Pemeriksaan harian dicatat {check.checked_by} {dateTime(check.checked_at)}
              {[!check.sales_ok && 'sales', !check.sheets_ok && 'sheet', !check.finance_ok && 'finance'].filter(Boolean).length
                ? <span className="neg"> · perlu tindak lanjut: {[!check.sales_ok && 'sales', !check.sheets_ok && 'sheet', !check.finance_ok && 'finance'].filter(Boolean).join(', ')}</span> : null}</span>
          ) : <span className="neg">Pemeriksaan harian belum dicatat</span>}
          {canEdit ? (
            <details style={{ marginLeft: 'auto' }}>
              <summary className="small" style={{ cursor: 'pointer' }}><u>Catat pemeriksaan</u></summary>
              <div style={{ marginTop: 8 }}>
                <ActionForm action={recordDailyCheck} submit="Simpan pemeriksaan" inline>
                  <label className="small"><input type="checkbox" name="sales_ok" defaultChecked={check?.sales_ok ?? false} /> Sales hari kemarin lengkap</label>
                  <label className="small"><input type="checkbox" name="sheets_ok" defaultChecked={check?.sheets_ok ?? false} /> Semua sheet sinkron</label>
                  <label className="small"><input type="checkbox" name="finance_ok" defaultChecked={check?.finance_ok ?? false} /> Finance & pembayaran diperiksa</label>
                  <input aria-label="Catatan" className="input" name="note" placeholder="Catatan" defaultValue={check?.note ?? ''} />
                </ActionForm>
              </div>
            </details>
          ) : null}
        </div>
      </section>
      {children}
    </>
  );
}
