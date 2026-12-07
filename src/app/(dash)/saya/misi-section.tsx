import { CriteriaBars } from '@/components/mission-progress';
import { rpc } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { rp } from '@/lib/format';
import { PLATFORM_LABEL, missionStatus, type MissionProgress } from '@/lib/live-mission';
import { tglPendek } from '@/lib/notify';

// Misi bonus host di Beranda portal: misi aktif yang masih berjalan atau baru selesai (≤ 14 hari).
export async function MisiSection({ host }: { host: string }) {
  const today = todayWib();
  const all = await rpc<MissionProgress[]>('live_mission_progress', { p_host: host, p_all: false });
  const cutoff = new Date(new Date(`${today}T00:00:00Z`).getTime() - 14 * 86400e3).toISOString().slice(0, 10);
  const list = all.filter((m) => m.end_date >= cutoff).sort((a, b) => a.end_date.localeCompare(b.end_date));
  const daysLeft = (end: string) => Math.round((new Date(`${end}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400e3);
  return (
    <section className="panel stack" id="misi">
      <div className="panel-head"><h2>Misi bonus</h2><p>Tulis <b>#host{host.toLowerCase()}</b> di judul video</p></div>
      {list.length ? list.map((m) => {
        const left = daysLeft(m.end_date);
        const status = missionStatus(m);
        return (
          <div key={m.mission_id} className="mission-card">
            <div className="mission-card-head">
              <b>{m.title}</b>
              <span className="mission-reward">{rp(m.reward, true)}</span>
            </div>
            <div className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className={`tag${status === 'Dibayar' ? ' pos' : status === 'Selesai' ? ' accent' : ''}`}>{status}</span>
              <span className="muted">{PLATFORM_LABEL[m.platform]} · {tglPendek(m.start_date)}–{tglPendek(m.end_date)}{status === 'Berjalan' ? (left >= 0 ? ` · sisa ${left + 1} hari` : ' · periode selesai, menunggu data') : ''}</span>
            </div>
            {m.description ? <p className="small">{m.description}</p> : null}
            <CriteriaBars criteria={m.criteria} />
          </div>
        );
      }) : <p className="small muted">Belum ada misi dari leader saat ini.</p>}
    </section>
  );
}
