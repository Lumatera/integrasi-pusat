import { ErrorPanel, PageHead } from '@/components/page-head';
import { canEditModule, requirePage, seesAdsData } from '@/lib/access';
import { rpc } from '@/lib/db';
import { dateOnly, dateTime, rp } from '@/lib/format';
import { KIND, divisiLabel } from '../_lib';
import { CampaignRow } from './campaign-row';
import { isSalesObjective, objectiveLabel } from '@/lib/ads/trend';
import { PromoRow } from './promo-row';
import { promoOps } from './ops';

type MpPromo = { platform: string; kind: string; promo_id: string; name: string | null; start_at: string; end_at: string; state: string; division: string };
type Promo = { marketplace: MpPromo[]; synced_at: string | null };
type TtCamp = { advertiser_id: string; campaign_id: string; name: string | null; objective: string | null; status: string; spend: number; revenue: number };
type SpCamp = { campaign_id: string; name: string | null; spend: number; revenue: number; last_spend: string | null };
type Ads = { tiktok: TtCamp[]; tiktok_synced_at: string | null; shopee: SpCamp[] };

const LIMIT = 60;
const roas = (spend: number, rev: number) => (spend > 0 ? `${(rev / spend).toFixed(1).replace('.', ',')}×` : '–');
const wib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

export default async function KelolaPage({ searchParams }: PageProps<'/promo/kelola'>) {
  const me = await requirePage('promo', 'kelola');
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.trim().toLowerCase().slice(0, 80) : '';
  // CEO hanya memantau di sini; Edge Function /admin/mp-write juga menolak akun CEO.
  const canPromo = !me.ceo && canEditModule(me, 'promo');
  const canAds = !me.ceo && canEditModule(me, 'ads');
  // Plan budget per campaign (plan Zahara): leader Ads atau Marketplace/Promosi
  const canPlan = !me.ceo && (canAds || canEditModule(me, 'promo'));
  // Data iklan (spend/omzet campaign) hanya untuk akun yang punya modul Ads
  const seeAds = seesAdsData(me);
  const today = wib();
  let promo: Promo, ads: Ads;
  try {
    [promo, ads] = await Promise.all([
      rpc<Promo>('dash_promo', { p_from: today, p_to: plus(today, 90), p_platform: 'all' }),
      seeAds ? rpc<Ads>('dash_ads_control', {}) : Promise.resolve<Ads>({ tiktok: [], tiktok_synced_at: null, shopee: [] }),
    ]);
  } catch (e) {
    return <><PageHead title="Kelola Promo & Iklan" /><ErrorPanel error={e} /></>;
  }
  const match = (...s: (string | null)[]) => !q || s.some((v) => v?.toLowerCase().includes(q));
  const promos = promo.marketplace
    .filter((p) => p.state === 'berjalan' || p.state === 'akan datang')
    .filter((p) => match(p.name, p.promo_id))
    .map((p) => ({ ...p, ops: promoOps(p.platform, p.kind, p.state) }));
  // Tanpa pencarian: hanya campaign yang menyala / berbelanja 7 hari. Dengan pencarian: semua yang cocok (untuk menyalakan lagi).
  const tt = ads.tiktok.filter((c) => (q ? match(c.name, c.campaign_id) : c.status === 'ENABLE' || c.spend > 0)).slice(0, LIMIT);
  const sh = ads.shopee.filter((c) => (q ? match(c.name, c.campaign_id) : c.spend > 0)).slice(0, LIMIT);

  return (
    <>
      <PageHead title="Kelola Promo & Iklan" updated={promo.synced_at} source="Shopee Open Platform · TikTok Shop · TikTok for Business"
        desc="Akhiri atau nonaktifkan promo, dan klik campaign iklan untuk melihat Performa Detail, rekomendasi tren, plan budget, serta aksi jeda/nyalakan/ubah budget ke marketplace. Setiap aksi minta konfirmasi dan tercatat atas nama akunmu." />

      <form className="row" style={{ gap: 8 }} role="search">
        <input name="q" defaultValue={q} placeholder="Cari nama atau ID promo/campaign" aria-label="Cari promo atau campaign" style={{ minWidth: 280 }} />
        <button className="btn ghost" type="submit">Cari</button>
        {q ? <a className="btn ghost" href="/promo/kelola">Reset</a> : null}
      </form>

      <section className="panel stack">
        <div className="panel-head"><h2>Promo berjalan &amp; akan datang</h2>
          <p>{canPromo ? 'Promo yang sudah selesai tidak bisa diubah lagi. Setelah aksi berhasil, daftar promo disegarkan dari marketplace.' : 'Akunmu hanya bisa melihat. Aksi promo untuk leader divisi yang punya modul Promosi.'}</p></div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Platform</th><th>Jenis</th><th>Nama promo</th><th>Divisi</th><th>Status</th><th>Periode</th><th>Performa</th></tr></thead>
          <tbody>
            {promos.length ? promos.map((p) => (
              <PromoRow key={`${p.platform}-${p.kind}-${p.promo_id}`} platform={p.platform} kind={p.kind} kindLabel={KIND[p.kind] ?? p.kind}
                id={p.promo_id} name={p.name ?? p.promo_id} state={p.state} ops={p.ops} canEdit={canPromo}>
                <td>{p.platform === 'tiktok' ? 'TikTok Shop' : 'Shopee'}</td>
                <td>{KIND[p.kind] ?? p.kind}</td>
                <td>{p.name ?? '(tanpa nama)'}<div className="small muted">ID {p.promo_id}</div></td>
                <td>{divisiLabel(p.division)}</td>
                <td><span className="chip">{p.state}</span></td>
                <td className="small">{dateTime(p.start_at)} – {dateTime(p.end_at)}</td>
              </PromoRow>
            )) : <tr><td colSpan={7} className="muted">Tidak ada promo berjalan atau akan datang{q ? ' yang cocok' : ''}.</td></tr>}
          </tbody>
        </table></div>
      </section>

      {seeAds ? <>
      <section className="panel stack">
        <div className="panel-head"><h2>Campaign TikTok Ads</h2>
          <p>Status dari sinkron terakhir ({dateTime(ads.tiktok_synced_at)}); spend dan omzet 7 hari terakhir. {q ? '' : 'Menampilkan campaign yang menyala atau berbelanja; cari nama untuk menyalakan campaign lama.'}</p></div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Campaign</th><th>Tujuan</th><th>Status</th><th className="num">Spend 7h</th><th className="num">Omzet 7h</th><th className="num">ROAS</th><th>Performa</th></tr></thead>
          <tbody>
            {tt.length ? tt.map((c) => (
              <CampaignRow key={`${c.advertiser_id}-${c.campaign_id}`} platform="tiktok_ads" id={c.campaign_id} account={c.advertiser_id}
                name={c.name ?? c.campaign_id} status={c.status} objective={c.objective} canEdit={canAds} canPlan={canPlan}
                ops={[c.status === 'ENABLE' ? 'ttads_disable' : 'ttads_enable', 'ttads_budget']}>
                <td>{c.name ?? c.campaign_id}<div className="small muted">ID {c.campaign_id} · akun {c.advertiser_id}</div></td>
                <td className="small">{objectiveLabel(c.objective)}{isSalesObjective(c.objective) ? null : <div className="muted">non-penjualan</div>}</td>
                <td><span className={`chip${c.status === 'ENABLE' ? ' live' : ''}`}>{c.status === 'ENABLE' ? 'menyala' : 'dijeda'}</span></td>
                <td className="num">{rp(c.spend)}</td>
                {isSalesObjective(c.objective) ? <>
                  <td className="num">{rp(c.revenue)}</td>
                  <td className="num">{roas(c.spend, c.revenue)}</td>
                </> : <td className="num muted" colSpan={2} title="TikTok tidak melacak omzet untuk tujuan ini">tidak dilacak</td>}
              </CampaignRow>
            )) : <tr><td colSpan={7} className="muted">Tidak ada campaign{q ? ' yang cocok' : ' yang menyala'}.</td></tr>}
          </tbody>
        </table></div>
      </section>

      <section className="panel stack">
        <div className="panel-head"><h2>Iklan manual Shopee</h2>
          <p>API Shopee tidak memberi status iklan, jadi yang tampil adalah iklan yang berbelanja 7 hari terakhir. Iklan GMV Max/otomatis diatur di Seller Center.</p></div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Iklan</th><th>Belanja terakhir</th><th className="num">Spend 7h</th><th className="num">Omzet 7h</th><th className="num">ROAS</th><th>Performa</th></tr></thead>
          <tbody>
            {sh.length ? sh.map((c) => (
              <CampaignRow key={c.campaign_id} platform="shopee_ads" id={c.campaign_id} name={c.name ?? c.campaign_id}
                canEdit={canAds} canPlan={canPlan} ops={['sp_pause', 'sp_resume', 'sp_budget']}>
                <td>{c.name ?? c.campaign_id}<div className="small muted">ID {c.campaign_id}</div></td>
                <td className="small">{c.last_spend ? dateOnly(c.last_spend) : 'tidak ada'}</td>
                <td className="num">{rp(c.spend)}</td>
                <td className="num">{rp(c.revenue)}</td>
                <td className="num">{roas(c.spend, c.revenue)}</td>
              </CampaignRow>
            )) : <tr><td colSpan={6} className="muted">Tidak ada iklan manual{q ? ' yang cocok' : ' yang berbelanja 7 hari terakhir'}.</td></tr>}
          </tbody>
        </table></div>
      </section>
      </> : null}
    </>
  );
}
