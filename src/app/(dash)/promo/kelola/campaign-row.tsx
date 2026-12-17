'use client';

import { useRef, useState } from 'react';
import { ActionForm } from '@/components/action-form';
import { campaignTrend, isSalesObjective, objectiveLabel, VERDICT_LABEL, type Verdict } from '@/lib/ads/trend';
import { campaignDetailAction, mpWriteAction, savePlanAction, type CampaignDetail } from './actions';
import { OPS, type Op } from './ops';

// Satu baris campaign yang bisa diklik → modal "Performa Detail" (performa 14 hari, rekomendasi tren,
// budget marketplace vs plan, dan aksi). Data detail baru diambil saat modal dibuka.
type Props = {
  platform: 'tiktok_ads' | 'shopee_ads'; id: string; account?: string; name: string; status?: string | null; objective?: string | null;
  ops: Op[]; canEdit: boolean; canPlan: boolean; children: React.ReactNode;
};

const rp = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 'N/A' : `Rp${Math.round(v).toLocaleString('id-ID')}`);
const n0 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 'N/A' : Math.round(v).toLocaleString('id-ID'));
const x1 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 'N/A' : `${v.toFixed(1).replace('.', ',')}×`);
const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '' : ` (${v > 0 ? '+' : ''}${Math.round(v)}%)`);
const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const TONE: Record<Verdict, string> = { naikkan: 'pos', pertahankan: 'pos', pantau: '', turunkan: 'neg', kurang_data: 'muted', non_penjualan: 'muted' };

export function OpForm({ op, id, account, name }: { op: Op; id: string; account?: string; name: string }) {
  const d = OPS[op];
  const budget = op === 'ttads_budget' || op === 'sp_budget';
  return (
    <ActionForm action={mpWriteAction} submit={d.label} inline danger={d.danger} label={`${d.label}: ${name}`}
      pendingLabel="Mengirim…" confirmText={`${d.confirm}\n\n${name}`}>
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="target" value={id} />
      {account ? <input type="hidden" name="account" value={account} /> : null}
      {budget ? <input name="budget" inputMode="numeric" placeholder="Budget harian (Rp)" aria-label={`Budget baru ${name}`} required style={{ width: 160 }} /> : null}
    </ActionForm>
  );
}

// Grafik batang kecil: omzet (isi) dan spend (garis tipis) per hari.
function Bars({ series }: { series: CampaignDetail['series'] }) {
  const max = Math.max(1, ...series.map((r) => Math.max(Number(r.revenue) || 0, Number(r.spend) || 0)));
  const w = 100 / Math.max(series.length, 1);
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="cm-bars" role="img" aria-label="Omzet dan spend harian 14 hari">
      {series.map((r, i) => {
        const hr = ((Number(r.revenue) || 0) / max) * 38, hs = ((Number(r.spend) || 0) / max) * 38;
        return (
          <g key={r.date}>
            <title>{`${r.date}: omzet ${rp(r.revenue)}, spend ${rp(r.spend)}`}</title>
            <rect x={i * w + w * 0.15} y={40 - hr} width={w * 0.7} height={hr} className="cm-rev" rx="0.6" />
            <rect x={i * w + w * 0.15} y={40 - hs - 0.6} width={w * 0.7} height="1.2" className="cm-spend" />
          </g>
        );
      })}
    </svg>
  );
}

export function CampaignRow({ platform, id, account, name, status, objective, ops, canEdit, canPlan, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<CampaignDetail | { error: string } | null>(null);

  const open = async () => {
    ref.current?.showModal();
    setData(null);
    setData(await campaignDetailAction(platform, id, account));
  };

  const today = todayWib();
  const d = data && !('error' in data) ? data : null;
  const sales = isSalesObjective(objective);
  const t = d ? campaignTrend(d.series, today, objective) : null;
  const last7 = d ? d.series.filter((r) => r.date < today).slice(-7) : [];
  const s7 = (k: 'orders' | 'impressions' | 'clicks') => last7.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const orders = s7('orders'), clicks = s7('clicks'), imp = s7('impressions');
  const spendToday = d?.series.find((r) => r.date === today)?.spend ?? null;
  const avgSpend = t ? t.cur.spend / Math.max(last7.length, 1) : null;
  const plan = d?.plan?.daily_budget ?? null;
  const daily = d?.budget_mode ? d.budget_mode.includes('DAY') : platform === 'shopee_ads';

  return (
    <tr className="row-click" onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, input, form, dialog')) void open(); }}>
      {children}
      <td>
        <button type="button" className="btn ghost" onClick={() => void open()} aria-haspopup="dialog">Detail</button>
        <dialog ref={ref} className="cm" aria-labelledby={`cm-${platform}-${id}`} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
          <div className="cm-card stack">
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h2 id={`cm-${platform}-${id}`} style={{ margin: 0 }}>Performa Detail</h2>
                <div>{name}</div>
                <div className="small muted">{platform === 'tiktok_ads' ? 'TikTok Ads' : 'Iklan manual Shopee'}{objective ? ` · ${objectiveLabel(objective)}` : ''} · ID {id}{status ? ` · ${status === 'ENABLE' ? 'menyala' : status}` : ''}</div>
              </div>
              <button type="button" className="btn ghost" onClick={() => ref.current?.close()} aria-label="Tutup">×</button>
            </div>

            {!data ? <p className="muted" aria-live="polite">Memuat performa…</p> : 'error' in data ? <p className="neg">{data.error}</p> : t ? <>
              <div className={`cm-verdict ${TONE[t.verdict]}`}>
                <strong>{VERDICT_LABEL[t.verdict]}</strong>
                <div className="small">{t.reason}</div>
                <div className="small muted">Rekomendasi dari tren 7 hari terakhir vs 7 hari sebelumnya. Keputusan tetap di tim Ads.</div>
              </div>

              <div className="cm-kpis">
                <div><span className="small muted">Spend 7h</span><strong>{rp(t.cur.spend)}</strong><span className="small muted">vs {rp(t.prev.spend)}</span></div>
                {sales ? <>
                <div><span className="small muted">Omzet 7h</span><strong>{rp(t.cur.revenue)}</strong><span className="small muted">{pc(t.revenueChangePct)}</span></div>
                <div><span className="small muted">ROAS</span><strong>{x1(t.cur.roas)}</strong><span className="small muted">vs {x1(t.prev.roas)}{pc(t.roasChangePct)}</span></div>
                <div><span className="small muted">Order 7h</span><strong>{n0(orders)}</strong><span className="small muted">Biaya/order {orders ? rp(t.cur.spend / orders) : 'N/A'}</span></div>
                </> : <>
                <div><span className="small muted">CPM (per 1.000 tayangan)</span><strong>{rp(t.cur.cpm)}</strong><span className="small muted">vs {rp(t.prev.cpm)}</span></div>
                <div><span className="small muted">Biaya per klik</span><strong>{clicks ? rp(t.cur.spend / clicks) : 'N/A'}</strong><span className="small muted">{clicks ? '' : 'klik tidak dihitung untuk campaign ini'}</span></div>
                <div><span className="small muted">Omzet</span><strong>tidak dilacak</strong><span className="small muted">bukan campaign penjualan</span></div>
                </>}
                <div><span className="small muted">Impresi · Klik</span><strong>{n0(imp)} · {n0(clicks)}</strong><span className="small muted">CTR {imp ? `${((clicks / imp) * 100).toFixed(2).replace('.', ',')}%` : 'N/A'}</span></div>
              </div>

              <div>
                <div className="small muted">{sales ? 'Omzet (batang) dan spend (garis) per hari, 14 hari' : 'Spend (garis) per hari, 14 hari; omzet tidak dilacak untuk tujuan ini'}</div>
                {d!.series.length ? <Bars series={d!.series} /> : <p className="muted small">Belum ada data harian.</p>}
              </div>

              <div className="cm-kpis">
                <div><span className="small muted">Budget di marketplace</span>
                  <strong>{d!.budget != null ? `${rp(d!.budget)}${daily ? '/hari' : ' total'}${d!.budget_mode?.includes('AUTO') ? ' · otomatis' : ''}` : 'N/A'}</strong>
                  <span className="small muted">{d!.budget != null && daily && spendToday != null ? `terpakai hari ini ${Math.round((spendToday / d!.budget) * 100)}%` : platform === 'shopee_ads' && d!.budget == null ? 'API Shopee belum memberi budget' : 'muncul setelah sinkron berikutnya'}</span></div>
                <div><span className="small muted">Plan budget harian</span>
                  <strong>{plan != null ? `${rp(plan)}/hari` : 'belum diisi'}</strong>
                  <span className="small muted">{plan && avgSpend != null ? `rata-rata spend ${rp(avgSpend)}/hari (${Math.round((avgSpend / plan) * 100)}% dari plan)` : ''}</span></div>
              </div>

              {canPlan ? (
                <ActionForm action={savePlanAction} submit="Simpan plan" inline label={`Simpan plan budget ${name}`}>
                  <input type="hidden" name="platform" value={platform} />
                  <input type="hidden" name="campaign_id" value={id} />
                  <input name="daily_budget" inputMode="numeric" defaultValue={plan ?? ''} placeholder="Plan budget harian (Rp)" aria-label={`Plan budget harian ${name}`} style={{ width: 180 }} />
                  <input name="note" defaultValue={d!.plan?.note ?? ''} placeholder="Catatan plan (opsional)" aria-label="Catatan plan" maxLength={200} style={{ minWidth: 200 }} />
                </ActionForm>
              ) : null}
              {d!.plan?.updated_by ? <div className="small muted">Plan terakhir diubah {d!.plan.updated_by}, {new Date(d!.plan.updated_at).toLocaleString('id-ID')}</div> : null}

              {canEdit && ops.length ? (
                <div className="stack" style={{ gap: 6 }}>
                  <div className="small muted">Aksi ke marketplace (minta konfirmasi, tercatat atas nama akunmu)</div>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{ops.map((op) => <OpForm key={op} op={op} id={id} account={account} name={name} />)}</div>
                </div>
              ) : <div className="small muted">Akunmu hanya bisa melihat. Aksi iklan untuk leader divisi yang punya modul Ads.</div>}
            </> : null}
          </div>
        </dialog>
      </td>
    </tr>
  );
}
