import { requireHost } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel } from '@/components/page-head';
import { db } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { REQ_STATUS, REQ_TYPE, requestProblems, shiftLabel, slotMap, type ShiftReq } from '@/lib/live-swap';
import { windowOf } from '@/lib/live-time';
import { PreviewBanner } from '../preview';
import { publishedWeeks, weekStartOf } from '@/lib/live-week';
import { cancelShiftRequestAction, declineShiftAction, offerCoverAction, offerSwapAction, takeShiftAction } from '../actions';

const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);

export default async function SayaTukar({ searchParams }: PageProps<'/saya/tukar'>) {
  const sp = await searchParams;
  const { host, preview } = await requireHost(sp);
  const today = todayWib(); const until = addDays(today, 21);
  // Load data + susun tampilan di luar try: try di bawah hanya menangkap error saat memuat data.
  const renderPage = async () => {
    const sb = db();
    const [slots, { data: sched }, { data: reqs }, { data: accts }] = await Promise.all([
      slotMap(),
      sb.from('live_schedule').select('date, slot_no, host_code').gte('date', today).lte('date', until).order('date'),
      sb.from('live_shift_requests').select('*').or(`status.in.(open,claimed),from_host.eq.${host},claimed_by.eq.${host}`).order('created_at', { ascending: false }).limit(200),
      sb.from('admin_users').select('host_code').not('host_code', 'is', null),
    ]);
    const now = Date.now();
    const pub = await publishedWeeks(today, until);
    const win = (date: string, slot: number) => { const s = slots.get(slot); return s ? windowOf(date, s) : null; };
    const future = (sched ?? []).filter((r) => pub.has(weekStartOf(r.date))).map((r) => ({ ...r, w: win(r.date, r.slot_no) })).filter((r) => r.w && r.w.start.getTime() > now)
      .sort((a, b) => a.w!.start.getTime() - b.w!.start.getTime());
    const mine = future.filter((r) => r.host_code === host);
    const others = future.filter((r) => r.host_code !== host && r.host_code !== 'PART_TIME');
    const all = (reqs ?? []) as ShiftReq[];
    const active = new Map(all.filter((r) => r.status === 'open' || r.status === 'claimed').map((r) => [`${r.date}|${r.slot_no}`, r]));
    const maxReq = all.reduce((m, r) => [r.date, r.swap_date ?? ''].reduce((a, b) => (b > a ? b : a), m), until);
    const pubAll = maxReq > until ? await publishedWeeks(today, maxReq) : pub;
    const visible = (r: ShiftReq) => pubAll.has(weekStartOf(r.date)) && (!r.swap_date || pubAll.has(weekStartOf(r.swap_date)));
    const offers = all.filter((r) => r.status === 'open' && visible(r) && r.from_host !== host && (r.type === 'open' || (r.type === 'cover' && (!r.target_host || r.target_host === host)) || (r.type === 'swap' && r.target_host === host)));
    const offerProblems = await Promise.all(offers.slice(0, 30).map((r) => requestProblems(r, host)));
    const history = all.filter((r) => r.from_host === host || r.claimed_by === host).slice(0, 30);
    const targets = (accts ?? []).map((a) => a.host_code as string).filter((h) => h !== host).sort();
    const byHost = new Map<string, typeof others>();
    for (const o of others) byHost.set(o.host_code, [...(byHost.get(o.host_code) ?? []), o]);
    return (
      <>
        {preview ? <PreviewBanner host={host} /> : null}
        <div className="page-head"><div className="stack" style={{ gap: 4 }}>
          <h1>Tukar Shift</h1>
          <p className="muted">Minta digantikan, tukar shift dengan host lain, atau ambil shift yang ditawarkan. Semua perubahan jadwal berlaku setelah disetujui leader.</p>
        </div></div>

        <section className="panel stack">
          <h2>Tawaran untuk kamu ({offers.length})</h2>
          {offers.length === 0 ? <p className="small muted">Belum ada tawaran shift.</p> : null}
          {offers.map((r, i) => {
            const p = offerProblems[i] ?? [];
            const directed = r.type === 'swap' || !!r.target_host;
            return (
              <div key={r.id} className={`cal-item ${slots.get(r.slot_no)?.platform === 'shopee' ? 'shopee' : 'tiktok'}`} style={{ gap: 6 }}>
                <b>{REQ_TYPE[r.type]} · {shiftLabel(win(r.date, r.slot_no))}</b>
                <span className="small">
                  {r.type === 'open' ? 'Slot kosong dari leader.' : r.type === 'swap' ? `${r.from_host} memberi shift ini, kamu memberi ${shiftLabel(win(r.swap_date!, r.swap_slot!))}.` : `${r.from_host} minta digantikan${r.target_host ? ' (khusus kamu)' : ''}.`}
                  {r.note ? ` Catatan: ${r.note}` : ''}
                </span>
                {p.length ? <span className="small neg">Tidak bisa diambil: {p.join('; ')}.</span> : null}
                {preview ? null : (
                  <div className="row" style={{ gap: 8 }}>
                    {p.length ? null : <ActionForm action={takeShiftAction} submit={r.type === 'swap' ? 'Terima tukar' : 'Ambil shift'} inline><input type="hidden" name="id" value={r.id} /></ActionForm>}
                    {directed ? <ActionForm action={declineShiftAction} submit="Tolak" inline danger confirmText="Tolak tawaran ini?"><input type="hidden" name="id" value={r.id} /></ActionForm> : null}
                  </div>
                )}
              </div>
            );
          })}
        </section>

        <section className="panel stack">
          <h2>Shift saya, 3 minggu ke depan</h2>
          {mine.length === 0 ? <p className="small muted">Tidak ada shift mendatang.</p> : null}
          <ul className="portal-list notif">
            {mine.map((m) => {
              const a = active.get(`${m.date}|${m.slot_no}`);
              return (
                <li key={`${m.date}${m.slot_no}`}>
                  <div className="stack" style={{ gap: 4, flex: 1 }}>
                    <b>{shiftLabel(m.w)}</b>
                    {a ? <span className="small"><span className={`tag ${REQ_STATUS[a.status][1]}`}>{REQ_STATUS[a.status][0]}</span> {REQ_TYPE[a.type]}{a.claimed_by ? ` · diambil ${a.claimed_by}` : a.target_host ? ` · ke ${a.target_host}` : ' · ke semua host'}</span> : null}
                    {!a && !preview ? (
                      <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                        <details><summary className="small">Minta digantikan</summary>
                          <ActionForm action={offerCoverAction} submit="Kirim">
                            <input type="hidden" name="date" value={m.date} /><input type="hidden" name="slot" value={m.slot_no} />
                            <select name="target" aria-label="Tawarkan ke" defaultValue=""><option value="">Semua host</option>{targets.map((t) => <option key={t}>{t}</option>)}</select>
                            <input aria-label="Alasan (opsional)" name="note" placeholder="Alasan (opsional)" maxLength={300} />
                          </ActionForm>
                        </details>
                        <details><summary className="small">Tukar dengan shift host lain</summary>
                          <ActionForm action={offerSwapAction} submit="Kirim permintaan tukar">
                            <input type="hidden" name="date" value={m.date} /><input type="hidden" name="slot" value={m.slot_no} />
                            <select name="swap" aria-label="Shift tujuan" required defaultValue="">
                              <option value="" disabled>Pilih shift host lain</option>
                              {[...byHost.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([h, list]) => (
                                <optgroup key={h} label={h}>{list.map((o) => <option key={`${o.date}|${o.slot_no}`} value={`${o.date}|${o.slot_no}`}>{shiftLabel(o.w)}</option>)}</optgroup>
                              ))}
                            </select>
                            <input aria-label="Catatan (opsional)" name="note" placeholder="Catatan (opsional)" maxLength={300} />
                          </ActionForm>
                        </details>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="panel stack">
          <h2>Riwayat permintaan saya</h2>
          {history.length === 0 ? <p className="small muted">Belum ada.</p> : null}
          <ul className="portal-list notif">
            {history.map((r) => (
              <li key={r.id}>
                <div className="stack" style={{ gap: 2 }}>
                  <b>{REQ_TYPE[r.type]} · {shiftLabel(win(r.date, r.slot_no))}</b>
                  <span className="small muted">{r.from_host === host ? (r.claimed_by ? `Diambil ${r.claimed_by}` : r.target_host ? `Ke ${r.target_host}` : 'Ke semua host') : `Kamu mengambil dari ${r.from_host ?? 'leader (open shift)'}`}{r.type === 'swap' && r.swap_date ? ` · tukar dengan ${shiftLabel(win(r.swap_date, r.swap_slot!))}` : ''}</span>
                  {r.leader_note ? <span className="small">Leader: {r.leader_note}</span> : null}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`tag ${REQ_STATUS[r.status][1]}`}>{REQ_STATUS[r.status][0]}</span>
                  {r.from_host === host && (r.status === 'open' || r.status === 'claimed') && !preview ? (
                    <ActionForm action={cancelShiftRequestAction} submit="Batalkan" inline danger confirmText="Batalkan permintaan ini?"><input type="hidden" name="id" value={r.id} /></ActionForm>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </>
    );
  };
  try {
    return await renderPage();
  } catch (e) { return <ErrorPanel error={e} />; }
}
