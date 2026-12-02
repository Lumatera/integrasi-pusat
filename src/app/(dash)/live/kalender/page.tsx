import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateOnly } from '@/lib/format';
import { todayWib } from '@/lib/filters';
import { deleteCampaignAction, saveCampaignAction } from '../_lib/actions';

const MP: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', semua: 'Semua' };
const STATUS = ['rencana', 'berjalan', 'selesai', 'batal'];

export default async function KalenderPage() {
  const me = await requirePage('live', 'kalender');
  const canEdit = canEditModule(me, 'live');
  const today = todayWib();
  try {
    const { data } = await db().from('live_campaigns').select('*').order('start_date', { ascending: false }).limit(300);
    const rows = data ?? [];
    const active = rows.filter((r) => r.start_date <= today && r.end_date >= today && r.status !== 'batal');
    const upcoming = rows.filter((r) => r.start_date > today && r.status !== 'batal').sort((a, b) => a.start_date.localeCompare(b.start_date));
    return (
      <>
        <PageHead title="Kalender Campaign" desc="Promo dan campaign live, diisi manual. Berjalan = tanggal hari ini ada di periodenya." bare />
        <div className="kpis">
          <div className="kpi lead"><span className="label">Sedang berjalan</span><span className="value">{active.length}</span><span className="sub">{active.map((r) => r.name).join(', ') || '–'}</span></div>
          <div className="kpi"><span className="label">Akan datang</span><span className="value">{upcoming.length}</span><span className="sub">{upcoming[0] ? `berikutnya: ${upcoming[0].name}, ${dateOnly(upcoming[0].start_date)}` : '–'}</span></div>
        </div>
        {canEdit ? (
          <section className="panel stack">
            <h2>Tambah campaign</h2>
            <ActionForm action={saveCampaignAction} submit="Tambah campaign" inline>
              <input name="name" placeholder="Nama campaign, mis. 12.12 Birthday Sale" required />
              <select name="marketplace" defaultValue="semua" aria-label="Marketplace"><option value="semua">Semua</option><option value="tiktok">TikTok</option><option value="shopee">Shopee</option></select>
              <input name="kind" placeholder="Jenis, mis. Twin date / Payday" />
              <input type="date" name="start_date" aria-label="Mulai" required />
              <input type="date" name="end_date" aria-label="Selesai" required />
              <select name="status" defaultValue="rencana" aria-label="Status">{STATUS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <input name="note" placeholder="Catatan" />
            </ActionForm>
          </section>
        ) : null}
        <section className="panel stack">
          <h2>Daftar campaign</h2>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Campaign</th><th>Marketplace</th><th>Jenis</th><th>Periode</th><th>Status</th><th>Catatan</th>{canEdit ? <th /> : null}</tr></thead>
              <tbody>
                {rows.length === 0 ? <tr><td colSpan={7} className="muted">Belum ada campaign. {canEdit ? 'Tambahkan lewat form di atas.' : ''}</td></tr> : null}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td><td>{MP[r.marketplace] ?? r.marketplace}</td><td>{r.kind ?? '–'}</td>
                    <td className="nowrap small">{dateOnly(r.start_date)} – {dateOnly(r.end_date)}</td>
                    <td>{canEdit ? (
                      <ActionForm action={saveCampaignAction} submit="Ubah" inline>
                        {['id', 'name', 'marketplace', 'kind', 'start_date', 'end_date', 'note'].map((k) => <input key={k} type="hidden" name={k} value={String(r[k] ?? '')} />)}
                        <select name="status" defaultValue={r.status} aria-label="Status">{STATUS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
                      </ActionForm>
                    ) : <span className="tag">{r.status}</span>}</td>
                    <td className="small">{r.note ?? '–'}</td>
                    {canEdit ? <td><ActionForm action={deleteCampaignAction} submit="Hapus" inline danger confirmText={`Hapus campaign "${r.name}"?`}><input type="hidden" name="id" value={r.id} /></ActionForm></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  } catch (e) {
    return <><PageHead title="Kalender Campaign" /><ErrorPanel error={e} /></>;
  }
}
