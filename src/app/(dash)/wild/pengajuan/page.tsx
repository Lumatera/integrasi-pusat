import Link from 'next/link';
import { requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { DataTable } from '@/components/data-table';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { dateOnly, dateTime, int, rp } from '@/lib/format';
import { loadAgg, loadFinance, loadParams, num, paramAt, targetsAt, wildRole } from '@/lib/wild/data';
import { ROLE_LABEL, STATUS_LABEL, STEPS, allowedTransitions, type Role, type Status } from '@/lib/wild/pengajuan';
import { CHANNEL_LABEL, PRODUCTS, monthRange, productName, sumByProduct, total } from '@/lib/wild/rules';
import { createPriceRequest, movePriceRequest, setTeamRole } from '../actions';
import { ChannelSelect, ProductSelect } from '../_ui';

type Req = {
  id: number; title: string; product: string | null; channel: string | null; normal_price: number | null; proposed_price: number; min_price: number | null;
  period_from: string | null; period_to: string | null; qty_plan: number | null; eval_month: string | null; rationale: string; status: Status;
  nai_decision_ref: string | null; qty_actual: number | null; evaluation: string | null; created_by: string; created_at: string; updated_at: string;
};
type Ev = { request_id: number; at: string; actor: string; role: string | null; from_status: string | null; to_status: string; note: string | null };

export default async function WildPengajuan({ searchParams }: PageProps<'/wild/pengajuan'>) {
  const me = await requirePage('wild', 'pengajuan');
  const sp = await searchParams;
  const today = todayWib();
  const month = typeof sp.bulan === 'string' && /^\d{4}-\d{2}$/.test(sp.bulan) ? sp.bulan : today.slice(0, 7);
  const view = async () => {
    const sb = db();
    const role = await wildRole(me);
    const { from, to } = monthRange(month);
    const [{ data: reqs, error }, { data: evs }, { data: roles }, params, agg, fin] = await Promise.all([
      sb.from('ws_price_requests').select('*').order('created_at', { ascending: false }).limit(300),
      sb.from('ws_price_request_events').select('request_id, at, actor, role, from_status, to_status, note').order('at', { ascending: true }).limit(3000),
      sb.from('ws_team_roles').select('username, role, updated_by, updated_at').order('role'),
      loadParams(), loadAgg(from, to > today ? today : to), loadFinance(),
    ]);
    if (error) throw error;
    const requests = (reqs ?? []) as Req[];
    const events = (evs ?? []) as Ev[];
    const qty = total(sumByProduct(agg));
    const target = total(targetsAt(params, from) as Record<string, number>);
    const obligation = num(paramAt(params, 'nai_commitment', null, from));
    const invIds = new Set(fin.invoices.filter((i) => i.status === 'terbit' && i.issued_date.startsWith(month)).map((i) => i.id));
    const paid = fin.allocations.filter((a) => !a.voided_at && a.invoice_id != null && invIds.has(a.invoice_id)).reduce((t, a) => t + a.amount, 0);
    const lastSales = agg.map((r) => r.d).sort().pop();

    return (
      <>
        <PageHead title="Wild Series · Pengajuan Harga" bare
          desc="Kontrol bersama BD / Marketplace / Finance. Harga di bawah minimum PKS memerlukan persetujuan NAI sebelum diterapkan di channel yang diajukan." />

        <section className="panel stack">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {STEPS.map((s, i) => <span key={s.label} className="chip">{i + 1}. {s.label}</span>)}
          </div>
          <div className="notice" role="status">
            <b>Persetujuan dicatat dengan bukti.</b> Business Development mengajukan harga, Marketplace menetapkan qty dan mencatat penjualan, Finance memvalidasi dampak.
            Pencatatan keputusan dilakukan berdasarkan persetujuan NAI yang diterima di luar situs. Peran Anda: <b>{role ? ROLE_LABEL[role] : 'belum diatur (minta Pemilik mengatur peran tim)'}</b>.
          </div>
          <form className="row" method="get" style={{ gap: 8, alignItems: 'center' }}>
            <label className="small" htmlFor="bulan">Periode evaluasi target</label>
            <input id="bulan" className="input" type="month" name="bulan" defaultValue={month} />
            <button className="btn ghost" type="submit">Tampilkan</button>
          </form>
          <div className="grid grid-2">
            <div className="stack" style={{ gap: 4 }}>
              <span className="small muted">Qty sales / target bulanan</span>
              <b style={{ fontSize: 20 }}>{int(qty)} / {int(target)} pcs</b>
              <span className="small muted">Gabungan empat SKU Wild · seluruh sumber sales{lastSales ? ` · data sampai ${dateOnly(lastSales)}` : ''}</span>
            </div>
            <div className="stack" style={{ gap: 4 }}>
              <span className="small muted">Pembayaran / target kewajiban</span>
              <b style={{ fontSize: 20 }}>{rp(paid)} / {obligation == null ? 'target perlu diisi' : rp(obligation)}</b>
              <span className="small muted">Alokasi Finance untuk invoice bulan {month}, termasuk transfer di bulan berikutnya · <Link href={`/wild/pembayaran?bulan=${month}`}>detail</Link></span>
            </div>
          </div>
        </section>

        {role === 'bd' || role === 'pemilik' ? (
          <details className="panel">
            <summary><b>+ Pengajuan baru</b></summary>
            <div style={{ marginTop: 12 }}>
              <ActionForm action={createPriceRequest} submit="Simpan draft">
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <input aria-label="Judul (mis. Promo 12.12 TikTok)" className="input" name="title" placeholder="Judul (mis. Promo 12.12 TikTok)" required style={{ minWidth: 260 }} />
                  <ProductSelect all required={false} />
                  <ChannelSelect />
                  <input aria-label="Harga normal (Rp)" className="input" name="normal_price" inputMode="numeric" placeholder="Harga normal (Rp)" />
                  <input aria-label="Harga diajukan (Rp)" className="input" name="proposed_price" inputMode="numeric" placeholder="Harga diajukan (Rp)" required />
                  <input aria-label="Harga minimum PKS (Rp)" className="input" name="min_price" inputMode="numeric" placeholder="Harga minimum PKS (Rp)" />
                  <input className="input" type="date" name="period_from" aria-label="Promo mulai" />
                  <input className="input" type="date" name="period_to" aria-label="Promo selesai" />
                  <input aria-label="Rencana qty" className="input" name="qty_plan" inputMode="numeric" placeholder="Rencana qty" />
                  <input className="input" type="month" name="eval_month" defaultValue={month} aria-label="Periode evaluasi" />
                </div>
                <textarea aria-label="Dasar pengajuan: tujuan, dampak ke target qty & kewajiban, pembanding harga" className="input" name="rationale" rows={3} placeholder="Dasar pengajuan: tujuan, dampak ke target qty & kewajiban, pembanding harga" required />
              </ActionForm>
            </div>
          </details>
        ) : null}

        <section className="panel stack">
          <div className="panel-head"><h2>Daftar pengajuan</h2><p>{requests.length} pengajuan · setiap pengajuan menyimpan harga, cakupan, dasar evaluasi, keputusan, dan riwayat perubahan.</p></div>
          {!requests.length ? <div className="empty">Belum ada pengajuan harga khusus. Business Development dapat memulai draft. Pengajuan tidak mengubah harga di marketplace.</div> : null}
          {requests.map((r) => {
            const acts = allowedTransitions(r.status, role);
            const hist = events.filter((e) => e.request_id === r.id);
            return (
              <details key={r.id} className="panel" open={acts.length > 0}>
                <summary>
                  <b>#{r.id} {r.title}</b> · <span className="tag">{STATUS_LABEL[r.status]}</span> · {r.product ? productName(r.product) : 'Semua produk'}
                  {r.channel ? ` · ${CHANNEL_LABEL[r.channel] ?? r.channel}` : ''} · {rp(r.proposed_price)}
                </summary>
                <div className="stack" style={{ marginTop: 10 }}>
                  <p className="small">Harga normal {rp(r.normal_price)} → diajukan <b>{rp(r.proposed_price)}</b>{r.min_price != null ? ` (minimum PKS ${rp(r.min_price)}${r.proposed_price < r.min_price ? ', di bawah minimum' : ''})` : ''} ·
                    periode {dateOnly(r.period_from)} s.d. {dateOnly(r.period_to)} · rencana qty {r.qty_plan == null ? '–' : int(r.qty_plan)} · evaluasi {r.eval_month ?? '–'} · oleh {r.created_by}</p>
                  <p className="small">{r.rationale}</p>
                  {r.nai_decision_ref ? <p className="small">Bukti keputusan NAI: {r.nai_decision_ref}</p> : null}
                  {r.qty_actual != null || r.evaluation ? <p className="small">Realisasi qty {r.qty_actual == null ? '–' : int(r.qty_actual)}{r.evaluation ? ` · evaluasi: ${r.evaluation}` : ''}</p> : null}
                  {acts.map((t) => (
                    <ActionForm key={t.to} action={movePriceRequest} submit={t.label} inline danger={t.danger} confirmText={t.danger ? `${t.label} pengajuan #${r.id}?` : undefined}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="to" value={t.to} />
                      {t.needs === 'note' ? <input aria-label="Catatan / alasan" className="input" name="note" placeholder="Catatan / alasan" required /> : null}
                      {t.needs === 'nai_ref' ? <input aria-label="Referensi bukti NAI (email/chat/surat + tanggal)" className="input" name="nai_ref" placeholder="Referensi bukti NAI (email/chat/surat + tanggal)" required style={{ minWidth: 280 }} /> : null}
                      {t.needs === 'evaluation' ? <><input aria-label="Qty aktual" className="input" name="qty_actual" inputMode="numeric" placeholder="Qty aktual" /><input aria-label="Hasil evaluasi & dampak" className="input" name="evaluation" placeholder="Hasil evaluasi & dampak" required style={{ minWidth: 280 }} /></> : null}
                      {t.to === 'implemented' ? <input aria-label="Qty terjual (opsional)" className="input" name="qty_actual" inputMode="numeric" placeholder="Qty terjual (opsional)" /> : null}
                    </ActionForm>
                  ))}
                  <DataTable search={false} rows={hist.map((e) => ({ ...e, from: e.from_status ? STATUS_LABEL[e.from_status as Status] : '', to: STATUS_LABEL[e.to_status as Status], role: e.role ? ROLE_LABEL[e.role as Role] : '' }))} cols={[
                    { key: 'at', label: 'Waktu', fmt: 'datetime' }, { key: 'actor', label: 'Oleh' }, { key: 'role', label: 'Peran' }, { key: 'from', label: 'Dari' }, { key: 'to', label: 'Ke', fmt: 'tag' }, { key: 'note', label: 'Catatan', fmt: 'clip' },
                  ]} />
                </div>
              </details>
            );
          })}
        </section>

        <details className="panel">
          <summary><b>Atur peran tim</b></summary>
          <div className="stack" style={{ marginTop: 12 }}>
            <p className="small muted">Akun akses penuh otomatis berperan Pemilik. Modul Wild Series khusus akun akses penuh, jadi peran di bawah hanya berlaku untuk akun akses penuh lain yang ingin dicatat sebagai BD/Marketplace/Finance.</p>
            <DataTable search={false} rows={(roles ?? []).map((r) => ({ ...r, role: ROLE_LABEL[r.role as Role] ?? r.role }))} empty="Belum ada peran tim." cols={[
              { key: 'username', label: 'Akun' }, { key: 'role', label: 'Peran' }, { key: 'updated_by', label: 'Diatur oleh' }, { key: 'updated_at', label: 'Waktu', fmt: 'datetime' },
            ]} />
            {role === 'pemilik' ? (
              <ActionForm action={setTeamRole} submit="Simpan peran" inline confirmText="Simpan perubahan peran? Bila memilih Hapus peran, akun kehilangan akses Wild Series.">
                <input aria-label="Username akun" className="input" name="username" autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder="Username akun" required />
                <select className="input" name="role" required defaultValue="" aria-label="Peran">
                  <option value="" disabled>Pilih peran</option>
                  {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  <option value="hapus">Hapus peran</option>
                </select>
              </ActionForm>
            ) : null}
          </div>
        </details>
        <p className="small muted">Produk: {PRODUCTS.map((p) => p.name).join(', ')}. Diperbarui {dateTime(new Date().toISOString())}.</p>
      </>
    );
  };
  try {
    return await view();
  } catch (e) {
    return <><PageHead title="Wild Series · Pengajuan Harga" bare /><ErrorPanel error={e} /></>;
  }
}
