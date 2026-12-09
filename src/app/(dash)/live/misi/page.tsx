import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { CriteriaBars } from '@/components/mission-progress';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db, rpc } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { dateTime, int, rp } from '@/lib/format';
import { METRICS, PLATFORM_LABEL, missionStatus, type MissionProgress } from '@/lib/live-mission';
import { tglPendek } from '@/lib/notify';
import { adjustAction, deleteMissionAction, markPaidAction, saveMissionAction, setVideoHostAction, toggleMissionAction } from './actions';

interface MissionRow { id: number; title: string; description: string | null; platform: string; start_date: string; end_date: string; reward: number; host_codes: string[] | null; criteria: { metric: string; target: number }[]; active: boolean; created_by: string | null }
interface VideoRow { platform: string; video_id: string; title: string | null; post_time: string | null; host_code: string | null; host_source: string | null }

const addDays = (d: string, k: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + k * 86400e3).toISOString().slice(0, 10);

export default async function MisiHostPage({ searchParams }: PageProps<'/live/misi'>) {
  const me = await requirePage('live', 'misi');
  const sp = await searchParams;
  const canEdit = canEditModule(me, 'live');
  const today = todayWib();
  let progress: MissionProgress[]; let missions: MissionRow[]; let hosts: { code: string; name: string | null }[]; let videos: VideoRow[];
  try {
    const [p, m, h, v] = await Promise.all([
      rpc<MissionProgress[]>('live_mission_progress', { p_host: null, p_all: true }),
      db().from('live_missions').select('id, title, description, platform, start_date, end_date, reward, host_codes, criteria, active, created_by').order('end_date', { ascending: false }).order('id', { ascending: false }),
      db().from('live_hosts').select('code, name').is('removed_at', null).neq('code', 'PART_TIME').order('code'),
      rpc<VideoRow[]>('live_videos_host', { p_from: addDays(today, -35), p_to: today }),
    ]);
    if (m.error) throw new Error(m.error.message);
    progress = p; missions = (m.data ?? []) as MissionRow[]; hosts = h.data ?? []; videos = v ?? [];
  } catch (e) { return <><PageHead title="Misi Host" bare /><ErrorPanel error={e} /></>; }

  const editId = typeof sp.edit === 'string' ? Number(sp.edit) : null;
  const editing = editId ? missions.find((m) => m.id === editId) ?? null : null;
  const tagged = videos.filter((v) => v.host_code).sort((a, b) => String(b.post_time).localeCompare(String(a.post_time)));
  const crit = (i: number) => editing?.criteria[i - 1];

  return (
    <>
      <PageHead title="Misi Host" desc="Misi bonus video untuk host. Capaian (jumlah video, views, like, dan lainnya) dihitung otomatis dari video akun toko; bonus dicatat terpisah dari Komisi Host." bare />
      <div className="notice" role="note">
        Host menandai videonya dengan menulis <b>#host&lt;kode&gt;</b> di judul video, contoh <b>#hostsasaa</b>. Capaian dihitung dari video yang di-post dalam periode misi dan diperbarui tiap 5 menit.
        Video Shopee akun toko belum tersedia dari API Shopee; untuk misi Shopee isi angkanya lewat <i>Angka manual</i>.
      </div>

      {canEdit ? (
        <details className="panel" open={!!editing || !missions.length}>
          <summary><b>{editing ? `Edit misi: ${editing.title}` : 'Buat misi baru'}</b></summary>
          <div style={{ marginTop: 12 }}>
            <ActionForm action={saveMissionAction} submit={editing ? 'Simpan perubahan' : 'Buat misi'}>
              {editing ? <input type="hidden" name="id" value={editing.id} /> : null}
              <div className="form-grid">
                <label>Judul misi<input name="title" required maxLength={120} defaultValue={editing?.title} placeholder="mis. 5 video Desember, 20 ribu views" /></label>
                <label>Platform
                  <select name="platform" defaultValue={editing?.platform ?? 'tiktok'}>
                    <option value="tiktok">TikTok</option><option value="shopee">Shopee</option><option value="all">TikTok + Shopee</option>
                  </select>
                </label>
                <label>Mulai<input type="date" name="start_date" required defaultValue={editing?.start_date ?? `${today.slice(0, 8)}01`} /></label>
                <label>Selesai<input type="date" name="end_date" required defaultValue={editing?.end_date} /></label>
                <label>Bonus (rupiah)<input name="reward" inputMode="numeric" required defaultValue={editing ? String(editing.reward) : ''} placeholder="mis. 250.000" /></label>
              </div>
              <label>Keterangan (opsional)<textarea name="description" rows={2} maxLength={1000} defaultValue={editing?.description ?? ''} placeholder="Aturan atau tema video" /></label>
              <fieldset className="stack" style={{ gap: 6 }}>
                <legend className="small muted">Kriteria (semua harus tercapai)</legend>
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <select name={`metric_${i}`} defaultValue={crit(i)?.metric ?? (i === 1 ? 'video_count' : '')} aria-label={`Jenis capaian ${i}`}>
                      <option value="">{i === 1 ? 'Pilih capaian' : '(tidak dipakai)'}</option>
                      {Object.entries(METRICS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
                    </select>
                    <input name={`target_${i}`} inputMode="numeric" placeholder="target, mis. 10.000" defaultValue={crit(i) ? String(crit(i)!.target) : ''} aria-label={`Target ${i}`} />
                  </div>
                ))}
              </fieldset>
              <fieldset className="stack" style={{ gap: 6 }}>
                <legend className="small muted">Host sasaran</legend>
                <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="all_hosts" defaultChecked={!editing || editing.host_codes == null} /> Semua host aktif</label>
                <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                  {hosts.map((h) => (
                    <label key={h.code} className="row small" style={{ gap: 4 }}>
                      <input type="checkbox" name="host" value={h.code} defaultChecked={!!editing?.host_codes?.includes(h.code)} /> {h.code}
                    </label>
                  ))}
                </div>
                <span className="small muted">Pilih host tertentu lalu hilangkan centang &quot;Semua host aktif&quot;.</span>
              </fieldset>
            </ActionForm>
            {editing ? <p className="small"><Link href="/live/misi">Batal edit</Link></p> : null}
          </div>
        </details>
      ) : null}

      {missions.length ? missions.map((m) => {
        const rows = progress.filter((p) => p.mission_id === m.id);
        const doneN = rows.filter((r) => r.completed_at || r.done).length;
        const paidN = rows.filter((r) => r.paid_at).length;
        const ended = m.end_date < today;
        return (
          <section key={m.id} className="panel stack">
            <div className="panel-head">
              <h2>{m.title}</h2>
              <span className={`tag${m.active ? '' : ' muted'}`}>{!m.active ? 'Nonaktif' : ended ? 'Periode selesai' : 'Aktif'}</span>
            </div>
            <p className="small muted">
              {PLATFORM_LABEL[m.platform]} · {tglPendek(m.start_date)}–{tglPendek(m.end_date)} · bonus <b>{rp(m.reward)}</b> · {m.host_codes ? `${m.host_codes.length} host` : 'semua host aktif'} · {doneN} selesai, {paidN} dibayar
            </p>
            {m.description ? <p className="small">{m.description}</p> : null}
            <p className="small">Kriteria: {m.criteria.map((c) => `${METRICS[c.metric as keyof typeof METRICS]?.label ?? c.metric} ≥ ${c.metric === 'gmv' ? rp(c.target) : int(c.target)}`).join(' dan ')}</p>
            {canEdit ? (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Link className="btn ghost" href={`/live/misi?edit=${m.id}`}>Edit</Link>
                <ActionForm action={toggleMissionAction} submit={m.active ? 'Nonaktifkan' : 'Aktifkan'} inline>
                  <input type="hidden" name="id" value={m.id} /><input type="hidden" name="active" value={m.active ? '0' : '1'} />
                </ActionForm>
                <ActionForm action={deleteMissionAction} submit="Hapus" inline danger confirmText={`Hapus misi "${m.title}"? Progres dan angka manualnya ikut terhapus.`}>
                  <input type="hidden" name="id" value={m.id} />
                </ActionForm>
              </div>
            ) : null}
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Host</th><th>Capaian</th><th>Status</th>{canEdit ? <th>Bonus</th> : null}</tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.host_code}>
                      <td><b>{r.host_code}</b></td>
                      <td style={{ minWidth: 260 }}><CriteriaBars criteria={r.criteria} compact /></td>
                      <td>
                        <span className={`tag${r.paid_at ? ' pos' : r.completed_at || r.done ? ' accent' : ''}`}>{missionStatus(r)}</span>
                        {r.completed_at ? <div className="small muted">{dateTime(r.completed_at)}</div> : null}
                      </td>
                      {canEdit ? (
                        <td>
                          {r.completed_at ? (
                            <ActionForm action={markPaidAction} submit={r.paid_at ? 'Batalkan dibayar' : 'Tandai dibayar'} inline label={`${r.paid_at ? 'Batalkan dibayar' : 'Tandai dibayar'} ${r.host_code}`} confirmText={r.paid_at ? `Batalkan status dibayar untuk ${r.host_code}?` : undefined}>
                              <input type="hidden" name="mission_id" value={m.id} /><input type="hidden" name="host" value={r.host_code} /><input type="hidden" name="paid" value={r.paid_at ? '0' : '1'} />
                            </ActionForm>
                          ) : <span className="small muted">belum tercapai</span>}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canEdit ? (
              <details>
                <summary className="small">Angka manual (video Shopee atau koreksi)</summary>
                <div style={{ marginTop: 8 }}>
                  <ActionForm action={adjustAction} submit="Simpan angka" inline>
                    <input type="hidden" name="mission_id" value={m.id} />
                    <select name="host" required aria-label="Host">{rows.map((r) => <option key={r.host_code} value={r.host_code}>{r.host_code}</option>)}</select>
                    <select name="metric" aria-label="Jenis capaian">{m.criteria.map((c) => <option key={c.metric} value={c.metric}>{METRICS[c.metric as keyof typeof METRICS]?.label ?? c.metric}</option>)}</select>
                    <input name="value" inputMode="numeric" placeholder="tambahan, 0 = hapus" aria-label="Nilai tambahan" />
                    <input name="note" placeholder="catatan (opsional)" maxLength={300} aria-label="Catatan" />
                  </ActionForm>
                  <p className="small muted">Angka ini ditambahkan ke hasil otomatis. Isi 0 untuk menghapus.</p>
                </div>
              </details>
            ) : null}
          </section>
        );
      }) : <div className="empty">Belum ada misi. {canEdit ? 'Buat misi pertama lewat form di atas.' : ''}</div>}

      <section className="panel stack">
        <div className="panel-head"><h2>Video host terdeteksi</h2><p>35 hari terakhir · {tagged.length} dari {videos.length} video akun toko punya host</p></div>
        {tagged.length ? (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Di-post</th><th>Host</th><th>Sumber</th><th>Judul</th><th>ID video</th></tr></thead>
              <tbody>
                {tagged.slice(0, 200).map((v) => (
                  <tr key={`${v.platform}${v.video_id}`}>
                    <td>{v.post_time ? dateTime(v.post_time) : '–'}</td>
                    <td><b>{v.host_code}</b></td>
                    <td>{v.host_source === 'manual' ? 'manual' : 'judul'}</td>
                    <td><span className="clip" title={v.title ?? ''}>{v.title}</span></td>
                    <td className="small">{v.video_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="small muted">Belum ada video dengan penanda #host&lt;kode&gt; dalam 35 hari terakhir.</p>}
        {canEdit ? (
          <details>
            <summary className="small">Pasangkan video ke host secara manual</summary>
            <div style={{ marginTop: 8 }}>
              <ActionForm action={setVideoHostAction} submit="Simpan" inline>
                <select name="platform" aria-label="Platform"><option value="tiktok_shop">TikTok</option><option value="shopee">Shopee</option></select>
                <input name="video_id" placeholder="ID video" required aria-label="ID video" />
                <select name="host" aria-label="Host">
                  <option value="">Ikuti penanda judul (hapus koreksi)</option>
                  <option value="-">Bukan video host</option>
                  {hosts.map((h) => <option key={h.code} value={h.code}>{h.code}</option>)}
                </select>
              </ActionForm>
              <p className="small muted">Dipakai bila host lupa menulis penanda atau penandanya salah. ID video ada di tabel Video (modul KOL &amp; Affiliate) atau di link video.</p>
            </div>
          </details>
        ) : null}
      </section>
    </>
  );
}
