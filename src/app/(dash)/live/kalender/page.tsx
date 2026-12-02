import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { DataTable } from '@/components/data-table';
import { rpc } from '@/lib/db';
import { parseFilters } from '@/lib/filters';
import { monthLabel, monthsInRange } from '../_lib/data';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { dateOnly } from '@/lib/format';
import { todayWib } from '@/lib/filters';
import { deleteCampaignAction, saveCampaignAction } from '../_lib/actions';
import { JadwalView } from '../jadwal/view';

const MP: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', semua: 'Semua' };
const STATUS = ['rencana', 'berjalan', 'selesai', 'batal'];

interface Promo { platform: string; kind: string; promo_id: string; name: string | null; start_at: string; end_at: string; status: string | null; detail: string | null; is_live: boolean }
interface Cal { promos: Promo[]; manual: Record<string, any>[]; synced_at: string | null }
const KIND: Record<string, string> = { discount: 'Diskon', flash_sale: 'Flash sale', voucher: 'Voucher', bundle: 'Bundle', add_on: 'Add-on', activity: 'Promosi', coupon: 'Kupon' };
const wib = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(0, 10);

function MonthGrid({ month, promos, manual }: { month: string; promos: Promo[]; manual: Record<string, any>[] }) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Senin = 0
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <h3>{monthLabel(month)}</h3>
      <div className="cal">
        {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => <div key={d} className="cal-h">{d}</div>)}
        {cells.map((day, i) => {
          if (!day) return <div key={i} className="cal-d empty" />;
          const man = manual.filter((c) => c.start_date <= day && c.end_date >= day);
          const pr = promos.filter((p) => wib(p.start_at) <= day && wib(p.end_at) >= day);
          // Tampilkan: promo live yang berjalan + promo yang mulai hari ini; sisanya (promo panjang yang sedang berjalan) cukup dihitung
          const live = pr.filter((p) => p.is_live);
          const starting = pr.filter((p) => !p.is_live && wib(p.start_at) === day);
          const shown = [...live, ...starting].slice(0, 4);
          return (
            <div key={day} className="cal-d">
              <span className="cal-n">{Number(day.slice(8))}</span>
              {man.map((c) => <span key={`m${c.id}`} className="cal-e manual" title={c.note ?? ''}>{c.name}</span>)}
              {shown.map((p) => <span key={`${p.platform}${p.kind}${p.promo_id}`} className={`cal-e ${p.platform}${p.is_live ? ' live' : ''}`} title={`${KIND[p.kind] ?? p.kind}: ${p.name ?? ''}`}>{p.is_live ? 'LIVE · ' : ''}{p.name ?? KIND[p.kind]}</span>)}
              {pr.length > shown.length ? <span className="cal-more">{pr.length - shown.length} promo lain berjalan</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default async function KalenderPage({ searchParams }: PageProps<'/live/kalender'>) {
  const me = await requirePage('live', 'kalender');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const onlyLive = sp.tampil === 'live';
  const canEdit = canEditModule(me, 'live');
  const today = todayWib();
  const view = sp.view === 'sesi' ? 'sesi' : 'promo';
  const strSp = Object.fromEntries(Object.entries(sp).filter(([k, v]) => typeof v === 'string' && !['view', 'tab', 'host', 'tampil'].includes(k))) as Record<string, string>;
  const viewHref = (v: string) => `/live/kalender?${new URLSearchParams({ ...strSp, view: v })}`;
  const views = (
    <nav className="seg" aria-label="Isi kalender">
      <Link href={viewHref('promo')} aria-current={view === 'promo' ? 'true' : undefined}>Promo</Link>
      <Link href={viewHref('sesi')} aria-current={view === 'sesi' ? 'true' : undefined}>Sesi</Link>
    </nav>
  );
  if (view === 'sesi') {
    return (
      <>
        <PageHead title="Kalender" desc="Jadwal sesi live host per bulan: siapa live di slot mana, libur, rekap, dan usulan perbaikan." bare />
        {views}
        <JadwalView me={me} sp={sp} />
      </>
    );
  }
  try {
    const { data } = await db().from('live_campaigns').select('*').order('start_date', { ascending: false }).limit(300);
    const rows = data ?? [];
    const cal = await rpc<Cal>('dash_live_calendar', { p_from: f.from, p_to: f.to });
    const pf = f.platform === 'shopee' ? 'shopee' : f.platform === 'tiktok_shop' ? 'tiktok' : null;
    const promos = cal.promos.filter((p) => (!pf || p.platform === pf) && (!onlyLive || p.is_live));
    const months = monthsInRange(f.from, f.to).slice(-3).map((m) => m.month);
    const qs = (t: string) => `/live/kalender?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, view: 'promo', tampil: t })}`;
    const active = rows.filter((r) => r.start_date <= today && r.end_date >= today && r.status !== 'batal');
    const upcoming = rows.filter((r) => r.start_date > today && r.status !== 'batal').sort((a, b) => a.start_date.localeCompare(b.start_date));
    return (
      <>
        <PageHead title="Kalender" desc="Campaign manual ditambah promo toko dari API marketplace: Shopee (diskon, flash sale toko, voucher, bundle, add-on) dan TikTok (promosi, kupon). Promo terkait live ditandai LIVE (nama memuat 'live', kupon live TikTok, atau voucher khusus live Shopee)."
          f={f} updated={cal.synced_at} source="shopee discount/flash sale/voucher/bundle/add-on · tiktok promotion activities/coupons (tiap 3 jam) + live_campaigns" />
        {views}
        <nav className="seg" aria-label="Tampilan promo">
          <Link href={qs('semua')} aria-current={!onlyLive ? 'true' : undefined}>Semua promo</Link>
          <Link href={qs('live')} aria-current={onlyLive ? 'true' : undefined}>Terkait live saja</Link>
        </nav>
        <section className="panel stack">
          {months.length < monthsInRange(f.from, f.to).length ? <p className="small muted">Rentang lebih dari 3 bulan: kalender menampilkan 3 bulan terakhir.</p> : null}
          {months.map((m) => <MonthGrid key={m} month={m} promos={promos} manual={cal.manual} />)}
          <p className="small muted">Tiap tanggal menampilkan campaign manual (ungu), promo terkait live (garis tebal), dan promo yang mulai hari itu (oranye = Shopee, hijau tosca = TikTok). Promo panjang yang sedang berjalan dihitung di baris bawah; daftar lengkap ada di tabel.</p>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Promo dari marketplace</h2><p>{promos.length} promo beririsan dengan rentang</p></div>
          <DataTable rows={promos.map((p) => ({ ...p, jenis: KIND[p.kind] ?? p.kind, live: p.is_live, platform: p.platform === 'tiktok' ? 'tiktok_shop' : 'shopee' }))} initialSort={{ key: 'start_at' }} cols={[
            { key: 'platform', label: 'Platform', fmt: 'platform' },
            { key: 'jenis', label: 'Jenis' },
            { key: 'name', label: 'Nama', fmt: 'clip' },
            { key: 'start_at', label: 'Mulai', fmt: 'datetime' },
            { key: 'end_at', label: 'Selesai', fmt: 'datetime' },
            { key: 'status', label: 'Status' },
            { key: 'live', label: 'Live', fmt: 'bool' },
          ]} />
        </section>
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
          <h2>Campaign manual</h2>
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
    return <><PageHead title="Kalender" /><ErrorPanel error={e} /></>;
  }
}
