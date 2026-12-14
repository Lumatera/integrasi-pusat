import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { todayWib } from '@/lib/filters';
import { dateOnly, dateTime, int, num, pct, rp, safeDiv } from '@/lib/format';
import { DIVISI, divisiLabel } from '../_lib';
import { savePlanAction, togglePlanAction } from './actions';

type Plan = {
  id: number; name: string; start_date: string; end_date: string; target_gmv: number | null; divisions: string[];
  promo_keywords: string[]; product_keywords: string[]; note: string | null; active: boolean; updated_by: string | null; updated_at: string;
  gmv: number; gmv_tiktok: number; gmv_shopee: number; gmv_whatsapp: number; orders: number;
  wa_promo_gmv: number; wa_promo_orders: number; mp_promos: number; days_total: number; days_elapsed: number;
};

const addDays = (d: string, k: number) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400e3).toISOString().slice(0, 10);
const idNum = (v: unknown) => (v == null ? '' : Math.round(num(v)).toLocaleString('id-ID'));

// Isian campaign; dipakai untuk tambah baru (tanpa plan) dan ubah (dengan plan)
function PlanFields({ plan, today }: { plan?: Plan; today: string }) {
  const sfx = plan ? `-${plan.id}` : '-baru';
  return (
    <div className="stack" style={{ gap: 8 }}>
      {plan ? <input type="hidden" name="id" value={plan.id} /> : null}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="stack small" style={{ gap: 2, flex: '2 1 220px' }}>Nama campaign
          <input name="name" required maxLength={120} defaultValue={plan?.name} placeholder="mis. Pertunjukan Akhir Musim Fiore" /></label>
        <label className="stack small" style={{ gap: 2 }}>Mulai
          <input type="date" name="start_date" required defaultValue={plan?.start_date ?? today} /></label>
        <label className="stack small" style={{ gap: 2 }}>Selesai
          <input type="date" name="end_date" required defaultValue={plan?.end_date ?? addDays(today, 13)} /></label>
        <label className="stack small" style={{ gap: 2, flex: '1 1 160px' }}>Target penjualan (Rp)
          <input name="target_gmv" inputMode="numeric" defaultValue={idNum(plan?.target_gmv)} placeholder="opsional" /></label>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="stack small" style={{ gap: 2, flex: '1 1 240px' }}>Kata kunci produk (pisah koma)
          <input name="product_keywords" defaultValue={plan?.product_keywords.join(', ')} placeholder="mis. fiore, lantis — kosong = semua produk" /></label>
        <label className="stack small" style={{ gap: 2, flex: '1 1 240px' }}>Kata kunci nama promo (pisah koma)
          <input name="promo_keywords" defaultValue={plan?.promo_keywords.join(', ')} placeholder="mis. fiore, scentplus day" /></label>
      </div>
      <fieldset className="row" style={{ gap: 12, flexWrap: 'wrap', border: 0, padding: 0, margin: 0 }}>
        <legend className="small" style={{ marginBottom: 4 }}>Divisi yang menjalankan</legend>
        {Object.entries(DIVISI).map(([k, label]) => (
          <label key={k} className="row small" style={{ gap: 4 }} htmlFor={`div-${k}${sfx}`}>
            <input id={`div-${k}${sfx}`} type="checkbox" name="divisions" value={k} defaultChecked={plan?.divisions.includes(k)} />{label}
          </label>
        ))}
      </fieldset>
      <label className="stack small" style={{ gap: 2 }}>Catatan
        <input name="note" maxLength={300} defaultValue={plan?.note ?? ''} placeholder="opsional, mis. mekanisme promo atau PIC" /></label>
    </div>
  );
}

function Progress({ p }: { p: Plan }) {
  const target = num(p.target_gmv);
  const ach = target ? safeDiv(p.gmv, target) : null;
  // Laju: target yang seharusnya sudah tercapai bila penjualan merata per hari
  const expected = target && p.days_total ? (target * p.days_elapsed) / p.days_total : null;
  const projection = p.days_elapsed ? (num(p.gmv) / p.days_elapsed) * p.days_total : null;
  const onTrack = expected != null ? num(p.gmv) >= expected : null;
  const fill = Math.min(100, Math.round((ach ?? 0) * 100));
  return (
    <ul className="mission-bars">
      <li>
        <span className="mission-bar-label">
          <span>Penjualan {rp(p.gmv, true)}{target ? ` dari target ${rp(target, true)}` : ''}</span>
          <b>{ach != null ? pct(ach, 0) : 'tanpa target'}</b>
        </span>
        {target ? <span className="mission-bar" role="img" aria-label={`Capaian ${pct(ach, 0)}`}><i className={ach != null && ach >= 1 ? 'done' : undefined} style={{ width: `${fill}%` }} /></span> : null}
      </li>
      <li className="small muted">
        Hari {int(p.days_elapsed)} dari {int(p.days_total)}
        {expected != null && p.days_elapsed > 0 && p.days_elapsed < p.days_total ? <> · seharusnya {rp(expected, true)} · <span className={onTrack ? 'pos' : 'neg'}>{onTrack ? 'sesuai laju' : `kurang ${rp(expected - num(p.gmv), true)}`}</span></> : null}
        {projection != null && p.days_elapsed < p.days_total ? <> · proyeksi akhir {rp(projection, true)}</> : null}
      </li>
    </ul>
  );
}

export default async function CampaignPage() {
  const me = await requirePage('promo', 'campaign');
  const canEdit = canEditModule(me, 'promo');
  const today = todayWib();
  let plans: Plan[];
  try {
    plans = await rpc<Plan[]>('promo_plan_progress', {});
  } catch (e) {
    return <><PageHead title="Campaign" bare /><ErrorPanel error={e} /></>;
  }
  const active = plans.filter((p) => p.active);
  const archived = plans.filter((p) => !p.active);
  return (
    <>
      <PageHead title="Campaign" bare
        desc="Campaign yang dipantau (mis. Scentplus Day, Fiore) dengan target penjualan. Penjualan dihitung dari pesanan Shopee, TikTok Shop, dan WhatsApp yang tidak batal dalam periode campaign." />

      {canEdit ? (
        <section className="panel stack">
          <h2>Tambah campaign</h2>
          <p className="small muted">
            <b>Kata kunci produk</b> menyaring penjualan ke produk yang nama atau SKU-nya mengandung kata itu; kosongkan untuk menghitung semua produk (cocok untuk campaign toko seperti Scentplus Day).{' '}
            <b>Kata kunci nama promo</b> mencocokkan promo marketplace dan promo pesanan WA yang namanya mengandung kata itu.
          </p>
          <ActionForm action={savePlanAction} submit="Tambah campaign"><PlanFields today={today} /></ActionForm>
        </section>
      ) : <div className="notice" role="status">Mode lihat saja. Campaign hanya bisa diubah leader divisi yang memegang modul Promosi &amp; Campaign.</div>}

      <section className="panel stack">
        <h2>Campaign aktif ({active.length})</h2>
        {active.length === 0 ? <p className="small muted">Belum ada campaign. {canEdit ? 'Tambahkan lewat form di atas.' : ''}</p> : null}
        {active.map((p) => {
          const status = p.end_date < today ? 'Selesai' : p.start_date > today ? 'Akan datang' : 'Berjalan';
          return (
            <article key={p.id} className="panel stack" style={{ gap: 10 }} aria-labelledby={`plan-${p.id}`}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <h3 id={`plan-${p.id}`} style={{ margin: 0 }}>{p.name}</h3>
                <span className={`tag ${status === 'Berjalan' ? 'ok' : status === 'Akan datang' ? 'warn' : ''}`.trim()}>{status}</span>
                <span className="small muted">{dateOnly(p.start_date)} – {dateOnly(p.end_date)}</span>
                {p.divisions.length ? <span className="small">· {p.divisions.map(divisiLabel).join(', ')}</span> : null}
              </div>
              <Progress p={p} />
              <div className="row small" style={{ gap: 16, flexWrap: 'wrap' }}>
                <span>TikTok Shop <b>{rp(p.gmv_tiktok, true)}</b></span>
                <span>Shopee <b>{rp(p.gmv_shopee, true)}</b></span>
                <span>WhatsApp <b>{rp(p.gmv_whatsapp, true)}</b></span>
                <span>{int(p.orders)} order</span>
                <span>{p.product_keywords.length ? `produk: ${p.product_keywords.join(', ')}` : 'semua produk'}</span>
              </div>
              {p.promo_keywords.length ? (
                <p className="small" style={{ margin: 0 }}>
                  Promo terkait ({p.promo_keywords.join(', ')}): <b>{int(p.mp_promos)}</b> promo marketplace ·
                  WA lewat promo <b>{rp(p.wa_promo_gmv, true)}</b> dari {int(p.wa_promo_orders)} order ·{' '}
                  <Link href="/promo">lihat daftar promo</Link>
                </p>
              ) : null}
              {p.note ? <p className="small muted" style={{ margin: 0 }}>{p.note}</p> : null}
              <p className="small muted" style={{ margin: 0 }}>Diubah {p.updated_by ?? '–'} · {dateTime(p.updated_at)}</p>
              {canEdit ? (
                <details>
                  <summary className="small">Ubah atau arsipkan</summary>
                  <div className="stack" style={{ gap: 12, marginTop: 8 }}>
                    <ActionForm action={savePlanAction} submit="Simpan perubahan" label={`Simpan perubahan ${p.name}`}><PlanFields plan={p} today={today} /></ActionForm>
                    <ActionForm action={togglePlanAction} submit="Arsipkan campaign" danger inline confirmText={`Arsipkan campaign "${p.name}"? Data tidak dihapus dan bisa diaktifkan lagi.`}>
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value="0" />
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </article>
          );
        })}
      </section>

      {archived.length ? (
        <section className="panel stack">
          <details>
            <summary><b>Arsip ({archived.length})</b></summary>
            <ul className="portal-list" style={{ marginTop: 8 }}>
              {archived.map((p) => (
                <li key={p.id}>
                  <b>{p.name}</b><span className="small muted">{dateOnly(p.start_date)} – {dateOnly(p.end_date)}</span>
                  <span className="small">{rp(p.gmv, true)}{p.target_gmv ? ` / ${rp(p.target_gmv, true)}` : ''}</span>
                  {canEdit ? (
                    <ActionForm action={togglePlanAction} submit="Aktifkan lagi" inline label={`Aktifkan lagi ${p.name}`}>
                      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value="1" />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}
    </>
  );
}
