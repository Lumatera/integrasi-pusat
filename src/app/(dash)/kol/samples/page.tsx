import Link from 'next/link';
import { canEditModule, requirePage } from '@/lib/access';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { db } from '@/lib/db';
import { edge } from '@/lib/edge';
import { dateTime, int, rp } from '@/lib/format';
import { ReviewButtons } from './review';

interface Sample {
  id: string; status: string;
  creator?: { username?: string; nickname?: string; follower_count?: number; gmv?: { amount?: string }; fulfillment_percentage?: string };
  product?: { id?: string; title?: string; sku_name?: string };
  commission_rate?: number | string | null; is_approvable?: boolean; approve_expiration_time?: number | string | null;
}
interface Samples { total: number; by_status: Record<string, number>; last_error: string | null; samples: Sample[] }

const STATUS: Record<string, string> = {
  PENDING: 'Menunggu tinjauan', AWAITING_SHIPMENT: 'Menunggu dikirim', SHIPPED: 'Dikirim', CONTENT_PENDING: 'Menunggu konten',
  COMPLETED: 'Selesai', REJECT_CANCELLED: 'Ditolak', OVERDUE_CANCELLED: 'Kedaluwarsa', WITHDRAW_CANCELLED: 'Ditarik kreator',
  SELLER_NOT_SHIP_CANCELLED: 'Batal, tidak dikirim', UNFULFILL_CANCELLED: 'Batal, tidak terpenuhi', UNFULFILLABLE_CANCELLED: 'Batal, tidak bisa dipenuhi',
  OPS_CANCELLED: 'Dibatalkan TikTok', DEL_OPEN_COLLAB: 'Kolaborasi dihapus',
};

export default async function SamplesPage({ searchParams }: PageProps<'/kol/samples'>) {
  const me = await requirePage('kol', 'samples');
  const canEdit = canEditModule(me, 'kol');
  const sp = await searchParams;
  const status = typeof sp.status === 'string' ? sp.status : 'PENDING';
  let d: Samples;
  try {
    const { data: conn } = await db().from('marketplace_connections').select('id').eq('label', 'tiktok_shop').maybeSingle();
    if (!conn) throw new Error('Koneksi TikTok Shop tidak ditemukan.');
    d = (await edge<{ data: Samples }>(`/admin/tiktok/kol/samples?connection_id=${conn.id}&status=${encodeURIComponent(status === 'all' ? '' : status)}`)).data;
  } catch (e) {
    return <><PageHead title="Permintaan sampel kreator" /><ErrorPanel error={e} /></>;
  }
  const statuses = Object.entries(d.by_status).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <PageHead title="Permintaan sampel kreator" bare
        desc="Permintaan sampel produk dari kreator affiliate TikTok, disinkron tiap jam. Setujui atau tolak langsung dari sini; tindakan dikirim ke TikTok." />
      <p className="small"><Link href="/kol">← Kembali ke KOL & Affiliate</Link></p>
      {d.last_error ? <div className="notice" role="alert">Sinkron terakhir gagal: {d.last_error}</div> : null}
      <nav className="seg" aria-label="Status">
        <Link href="/kol/samples?status=all" aria-current={status === 'all' ? 'true' : undefined}>Semua ({int(d.total)})</Link>
        {statuses.map(([s, n]) => (
          <Link key={s} href={`/kol/samples?status=${s}`} aria-current={status === s ? 'true' : undefined}>{STATUS[s] ?? s} ({int(n)})</Link>
        ))}
      </nav>
      <section className="panel">
        <div className="panel-head"><h2>{status === 'all' ? 'Semua permintaan' : STATUS[status] ?? status}</h2><p>Maksimal 200 baris</p></div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Kreator</th><th className="num">Follower</th><th className="num">GMV kreator</th><th className="num">Pemenuhan</th><th>Produk</th><th className="num">Komisi</th><th>Status</th><th>Batas tinjau</th><th /></tr></thead>
            <tbody>
              {d.samples.length === 0 ? <tr><td colSpan={9} className="muted">Tidak ada permintaan dengan status ini.</td></tr> : null}
              {d.samples.map((x) => {
                const name = x.creator?.username ? `@${x.creator.username}` : x.creator?.nickname ?? '–';
                const rate = x.commission_rate != null && x.commission_rate !== '' ? Number(x.commission_rate) : null;
                return (
                  <tr key={x.id}>
                    <td>{name}{x.creator?.nickname ? <div className="small muted">{x.creator.nickname}</div> : null}</td>
                    <td className="num">{x.creator?.follower_count != null ? int(x.creator.follower_count) : '–'}</td>
                    <td className="num">{x.creator?.gmv?.amount ? rp(x.creator.gmv.amount, true) : '–'}</td>
                    <td className="num">{x.creator?.fulfillment_percentage ? `${x.creator.fulfillment_percentage}%` : '–'}</td>
                    <td>{x.product?.title ?? x.product?.id ?? '–'}{x.product?.sku_name ? <div className="small muted">{x.product.sku_name}</div> : null}</td>
                    <td className="num">{rate == null ? '–' : `${(rate <= 1 ? rate * 100 : rate / 100).toFixed(0)}%`}</td>
                    <td className="small">{STATUS[x.status] ?? x.status}</td>
                    <td className="nowrap small">{x.approve_expiration_time ? dateTime(new Date(Number(x.approve_expiration_time) * 1000).toISOString()) : '–'}</td>
                    <td>{canEdit && x.status === 'PENDING' && x.is_approvable !== false ? <ReviewButtons id={x.id} creator={name} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
