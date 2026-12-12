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
import { analyze, type Assign, type Leave, type Slot } from '@/lib/live-schedule';
import { CalendarBoard, type BManual } from './board';

const MP: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', semua: 'Semua' };
const STATUS = ['rencana', 'berjalan', 'selesai', 'batal'];

interface Promo { platform: string; kind: string; promo_id: string; name: string | null; start_at: string; end_at: string; status: string | null; detail: string | null; is_live: boolean }
interface Cal { promos: Promo[]; manual: (Omit<BManual, 'kind' | 'note'> & { kind?: string | null; note?: string | null })[]; synced_at: string | null }
interface Sched { slots: Slot[]; schedule: Assign[]; leaves: Leave[] }
const KIND: Record<string, string> = { discount: 'Diskon', flash_sale: 'Flash sale', voucher: 'Voucher', bundle: 'Bundle', add_on: 'Add-on', activity: 'Promosi', coupon: 'Kupon' };

export default async function KalenderPage({ searchParams }: PageProps<'/live/kalender'>) {
  const me = await requirePage('live', 'kalender');
  const sp = await searchParams;
  const f = parseFilters(sp);
  const onlyLive = sp.tampil === 'live';
  const canEdit = canEditModule(me, 'live');
  const today = todayWib();
  const bagian = sp.bagian === 'jadwal' ? 'jadwal' : sp.bagian === 'promo' ? 'promo' : 'kalender';
  const keep = (extra: Record<string, string>, drop: string[] = []) => `/live/kalender?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => typeof v === 'string' && !drop.includes(k))) as Record<string, string>, ...extra })}`;
  const tabs = (
    <nav className="seg kal-tabs" aria-label="Bagian kalender">
      <Link href={keep({ bagian: 'kalender' }, ['tab', 'host', 'minggu'])} aria-current={bagian === 'kalender' ? 'true' : undefined}>Kalender</Link>
      <Link href={keep({ bagian: 'jadwal' }, ['bulan'])} aria-current={bagian === 'jadwal' ? 'true' : undefined}>Jadwal host</Link>
      <Link href={keep({ bagian: 'promo' }, ['tab', 'host', 'minggu', 'bulan'])} aria-current={bagian === 'promo' ? 'true' : undefined}>Promo &amp; campaign</Link>
    </nav>
  );
  const head = (updated?: string | null) => (
    <PageHead title="Kalender" desc="Promo, campaign, dan jadwal sesi live host. Klik tanggal di kalender untuk melihat promo yang berjalan dan host yang live hari itu."
      f={f} updated={updated} source="shopee/tiktok promo API (tiap 3 jam) · live_campaigns · jadwal host live" />
  );
  // Tab Jadwal host memuat datanya sendiri
  if (bagian === 'jadwal') return <>{head()}{tabs}<JadwalView me={me} sp={sp} /></>;
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const allMonths = monthsInRange(f.from, f.to).map((m) => m.month);
    const month = typeof sp.bulan === 'string' && allMonths.includes(sp.bulan) ? sp.bulan : allMonths.includes(today.slice(0, 7)) ? today.slice(0, 7) : allMonths[allMonths.length - 1];
    const months = [month];
    const [{ data }, cal, scheds] = await Promise.all([
      bagian === 'promo' ? db().from('live_campaigns').select('*').order('start_date', { ascending: false }).limit(300) : Promise.resolve({ data: null }),
      rpc<Cal>('dash_live_calendar', { p_from: f.from, p_to: f.to }),
      bagian === 'kalender' ? Promise.all(months.map((m) => rpc<Sched>('dash_live_schedule', { p_month: `${m}-01` }).then((d) => ({ m, d })).catch(() => null))) : Promise.resolve([]),
    ]);
    const rows = data ?? [];
    const pf = f.platform === 'shopee' ? 'shopee' : f.platform === 'tiktok_shop' ? 'tiktok' : null;
    const promos = cal.promos.filter((p) => (!pf || p.platform === pf) && (!onlyLive || p.is_live));
    if (bagian === 'kalender') {
      // Sesi live bulan yang tampil (hanya bila jadwalnya sudah diisi)
      const ok = scheds.filter((x): x is { m: string; d: Sched } => !!x && x.d.schedule.some((a) => a.date.startsWith(x.m)));
      const slotsAll = ok[0] ? [...ok[0].d.slots].sort((a, b) => a.slot_no - b.slot_no) : [];
      const slots = slotsAll.filter((s) => !pf || s.platform === pf);
      const sessions = ok.flatMap(({ m, d }) => d.schedule.filter((a) => a.date.startsWith(m)));
      const leaves = ok.flatMap(({ m, d }) => d.leaves.filter((l) => l.date.startsWith(m)));
      const problems = ok.flatMap(({ m, d }) => analyze(m, [...d.slots].sort((a, b) => a.slot_no - b.slot_no), d.schedule, d.leaves).filter((p) => p.kind !== 'kosong'))
        .map((p) => ({ date: p.date, slot: p.slot, kind: p.kind, text: p.text }));
      return (
        <>
          {head(cal.synced_at)}
          {tabs}
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            {allMonths.length > 1 ? (
              <nav className="seg" aria-label="Bulan">
                {allMonths.map((m) => <Link key={m} href={keep({ bulan: m })} aria-current={m === month ? 'true' : undefined}>{monthLabel(m)}</Link>)}
              </nav>
            ) : null}
            <nav className="seg" aria-label="Tampilan promo">
              <Link href={keep({ tampil: 'semua' })} aria-current={!onlyLive ? 'true' : undefined}>Semua promo</Link>
              <Link href={keep({ tampil: 'live' })} aria-current={onlyLive ? 'true' : undefined}>Promo terkait live</Link>
            </nav>
          </div>
          <CalendarBoard months={months} today={today} scheduleMonths={ok.map((x) => x.m)}
            promos={promos.map(({ detail: _d, ...p }) => p)}
            manual={cal.manual.map((c) => ({ id: c.id, name: c.name, marketplace: c.marketplace, kind: c.kind ?? null, start_date: c.start_date, end_date: c.end_date, status: c.status, note: c.note ?? null }))}
            slots={slots.map((s) => ({ slot_no: s.slot_no, platform: s.platform, start: s.start_time, end: s.end_time }))}
            sessions={sessions} leaves={leaves} problems={problems} />
        </>
      );
    }
    const active = rows.filter((r) => r.start_date <= today && r.end_date >= today && r.status !== 'batal');
    const upcoming = rows.filter((r) => r.start_date > today && r.status !== 'batal').sort((a, b) => a.start_date.localeCompare(b.start_date));
    return (
      <>
        {head(cal.synced_at)}
        {tabs}
        <nav className="seg" aria-label="Tampilan promo">
          <Link href={keep({ tampil: 'semua' })} aria-current={!onlyLive ? 'true' : undefined}>Semua promo</Link>
          <Link href={keep({ tampil: 'live' })} aria-current={onlyLive ? 'true' : undefined}>Promo terkait live</Link>
        </nav>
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
              <input aria-label="Nama campaign, mis. 12.12 Birthday Sale" name="name" placeholder="Nama campaign, mis. 12.12 Birthday Sale" required />
              <select name="marketplace" defaultValue="semua" aria-label="Marketplace"><option value="semua">Semua</option><option value="tiktok">TikTok</option><option value="shopee">Shopee</option></select>
              <input aria-label="Jenis, mis. Twin date / Payday" name="kind" placeholder="Jenis, mis. Twin date / Payday" />
              <input type="date" name="start_date" aria-label="Mulai" required />
              <input type="date" name="end_date" aria-label="Selesai" required />
              <select name="status" defaultValue="rencana" aria-label="Status">{STATUS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <input aria-label="Catatan" name="note" placeholder="Catatan" />
            </ActionForm>
          </section>
        ) : null}
        <section className="panel stack">
          <h2>Campaign manual</h2>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Campaign</th><th>Marketplace</th><th>Jenis</th><th>Periode</th><th>Status</th><th>Catatan</th>{canEdit ? <th><span className="sr-only">Aksi</span></th> : null}</tr></thead>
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
  };
  try {
    return await renderPage();
  } catch (e) {
    return <><PageHead title="Kalender" /><ErrorPanel error={e} /></>;
  }
}
