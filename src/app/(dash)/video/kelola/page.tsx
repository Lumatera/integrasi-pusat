import Image from 'next/image';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { canEditModule, requirePage } from '@/lib/access';
import { db } from '@/lib/db';
import { dateTime } from '@/lib/format';
import { deleteAction, postAction, saveDraftAction } from './actions';
import { CAPTION_MAX, ITEMS_MAX } from './payload';
import { ResumeButton, Uploader } from './uploader';

type Row = {
  id: string; username: string | null; file_name: string; duration: number; status: string; parts_done: number; parts_total: number | null;
  covers: string[] | null; caption: string | null; cover_image_url: string | null; items: { item_id: number }[];
  allow_duet: boolean; allow_stitch: boolean; aigc_label: boolean; scheduled_post_time: string | null;
  post_id: string | null; error: string | null; created_at: string; updated_at: string;
};
type Product = { product_id: string; title: string | null };

const STATUS: Record<string, [string, string]> = {
  uploading: ['Mengunggah', ''], processing: ['Diproses Shopee', ''], ready: ['Siap diisi', ''], draft: ['Draf', ''],
  scheduled: ['Terjadwal', 'live'], posted: ['Tayang', 'live'], deleted: ['Dihapus', ''], failed: ['Gagal', ''],
};

// Input datetime-local berisi jam WIB; nilai tersimpan diubah balik ke format itu.
const toWibInput = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 7 * 3600e3).toISOString().slice(0, 16) : '');

function DraftForm({ v, products }: { v: Row; products: Product[] }) {
  const chosen = new Set((v.items ?? []).map((i) => String(i.item_id)));
  return (
    <ActionForm action={saveDraftAction} submit="Simpan draf" label={`Simpan draf ${v.file_name}`}>
      <input type="hidden" name="id" value={v.id} />
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend>Cover</legend>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {(v.covers ?? []).slice(0, 12).map((c, i) => (
            <label key={c} className="stack" style={{ gap: 2, alignItems: 'center' }}>
              <Image src={c} alt={`Frame ${i + 1}`} width={72} height={128} unoptimized style={{ objectFit: 'cover', borderRadius: 6 }} />
              <input type="radio" name="cover" value={c} defaultChecked={c === (v.cover_image_url ?? v.covers?.[0])} aria-label={`Pakai frame ${i + 1} sebagai cover`} />
            </label>
          ))}
        </div>
      </fieldset>
      <label className="stack" style={{ gap: 4 }}>
        <span>Caption (maks. {CAPTION_MAX} karakter)</span>
        <textarea name="caption" maxLength={CAPTION_MAX} rows={3} defaultValue={v.caption ?? ''} />
      </label>
      <fieldset className="stack" style={{ gap: 4 }}>
        <legend>Produk yang ditautkan (maks. {ITEMS_MAX})</legend>
        {products.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 4, maxHeight: 220, overflow: 'auto' }}>
            {products.map((p) => (
              <label key={p.product_id} className="row small" style={{ gap: 6 }}>
                <input type="checkbox" name="items" value={p.product_id} defaultChecked={chosen.has(p.product_id)} />
                <span>{p.title ?? p.product_id}</span>
              </label>
            ))}
          </div>
        ) : <span className="small muted">Belum ada produk Shopee aktif dari sinkron listing.</span>}
      </fieldset>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="duet" defaultChecked={v.allow_duet} /> Izinkan duet</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="stitch" defaultChecked={v.allow_stitch} /> Izinkan stitch</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" name="aigc" defaultChecked={v.aigc_label} /> Berisi konten AI (label AI tampil ke penonton)</label>
      </div>
      <label className="stack" style={{ gap: 4, maxWidth: 260 }}>
        <span>Jadwal posting (WIB, opsional)</span>
        <input type="datetime-local" name="schedule" defaultValue={toWibInput(v.scheduled_post_time)} />
        <span className="small muted">Kosongkan untuk tayang saat tombol Posting ditekan. Jadwal 15 menit – 30 hari ke depan.</span>
      </label>
    </ActionForm>
  );
}

export default async function KelolaVideoPage() {
  const me = await requirePage('marketplace', 'video_kelola');
  const canEdit = !me.ceo && canEditModule(me, 'marketplace');
  const [rows, prods] = await Promise.all([
    db().from('video_uploads').select('*').order('created_at', { ascending: false }).limit(40),
    db().from('mp_listings').select('product_id, title').eq('platform', 'shopee').eq('product_status', 'NORMAL'),
  ]);
  if (rows.error) return <><PageHead title="Kelola Shopee Video" /><ErrorPanel error={rows.error} /></>;
  // mp_listings berisi satu baris per varian; pilihan produk cukup satu per product_id
  const products = [...new Map(((prods.data ?? []) as Product[]).map((p) => [p.product_id, p])).values()]
    .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'id'));
  const list = (rows.data ?? []) as Row[];

  return (
    <>
      <PageHead title="Kelola Shopee Video" source="Shopee Open Platform · v2.media + v2.video"
        desc="Unggah video ke Shopee Video, pilih cover, tautkan produk, lalu posting langsung atau terjadwal. Setiap posting dan penghapusan minta konfirmasi dan tercatat atas nama akunmu." />

      <section className="panel stack">
        <div className="panel-head"><h2>Unggah video baru</h2>
          <p>{canEdit
            ? 'File dikirim ke penyimpanan sementara, diteruskan ke Shopee, lalu dihapus setelah Shopee selesai memproses. Jangan tutup tab sampai cover muncul.'
            : 'Akunmu hanya bisa melihat. Unggah dan posting video untuk leader divisi Marketplace.'}</p></div>
        {canEdit ? <Uploader /> : null}
      </section>

      <section className="panel stack">
        <div className="panel-head"><h2>Video yang diunggah dari dashboard</h2>
          <p>Video yang dibuat di Seller Center tidak muncul di sini. Info video hanya bisa diubah sebelum diposting.</p></div>
        {list.length ? list.map((v) => {
          const [label, tone] = STATUS[v.status] ?? [v.status, ''];
          const stuck = v.status === 'uploading' || v.status === 'processing';
          const editable = v.status === 'ready' || v.status === 'draft';
          const deletable = ['ready', 'draft', 'posted', 'scheduled'].includes(v.status);
          return (
            <article key={v.id} className="panel stack" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <div>
                  <strong>{v.file_name}</strong> <span className={`chip${tone ? ` ${tone}` : ''}`}>{label}</span>
                  <div className="small muted">
                    {v.duration} detik · diunggah {dateTime(v.created_at)}{v.username ? ` oleh ${v.username}` : ''}
                    {v.status === 'uploading' && v.parts_total ? ` · bagian ${v.parts_done}/${v.parts_total}` : ''}
                    {v.scheduled_post_time && v.status !== 'deleted' ? ` · jadwal ${dateTime(v.scheduled_post_time)}` : ''}
                    {v.post_id ? ` · post ID ${v.post_id}` : ''}
                  </div>
                  {v.error ? <div className="small neg">{v.error}</div> : null}
                </div>
                {canEdit ? (
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {stuck ? <ResumeButton id={v.id} /> : null}
                    {v.status === 'draft' ? (
                      <ActionForm action={postAction} submit={v.scheduled_post_time ? 'Jadwalkan posting' : 'Posting sekarang'} inline
                        label={`Posting ${v.file_name}`} pendingLabel="Mengirim…"
                        confirmText={`${v.scheduled_post_time ? `Jadwalkan video ini tayang ${dateTime(v.scheduled_post_time)}` : 'Posting video ini ke Shopee Video sekarang'}?\n\n${v.file_name}\n${v.caption ?? '(tanpa caption)'}`}>
                        <input type="hidden" name="id" value={v.id} />
                      </ActionForm>
                    ) : null}
                    {deletable ? (
                      <ActionForm action={deleteAction} submit="Hapus" inline danger label={`Hapus ${v.file_name}`} pendingLabel="Menghapus…"
                        confirmText={`Hapus video ini dari Shopee${v.post_id ? ' (video sudah tayang, penonton tidak bisa melihatnya lagi)' : ''}? Tindakan ini tidak bisa dibatalkan.\n\n${v.file_name}`}>
                        <input type="hidden" name="id" value={v.id} />
                      </ActionForm>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {canEdit && editable ? <DraftForm v={v} products={products} /> : null}
            </article>
          );
        }) : <p className="muted">Belum ada video yang diunggah dari dashboard.</p>}
      </section>
    </>
  );
}
