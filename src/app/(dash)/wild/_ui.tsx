import Link from 'next/link';
import { ActionForm } from '@/components/action-form';
import { dateTime } from '@/lib/format';
import { PRODUCTS, CHANNEL_LABEL } from '@/lib/wild/rules';
import { refreshModule, syncSheets } from './actions';
import { loadSheetSources, sheetUrl } from '@/lib/wild/data';

// Status sinkronisasi + tombol Muat Ulang Modul (menjalankan ws_refresh di server).
export function SyncBar({ run, canEdit }: { run: { started_at: string; finished_at: string | null; status: string; error: string | null } | null; canEdit: boolean }) {
  const ok = run?.status === 'ok';
  return (
    <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      <span className={`chip${ok ? ' live' : ''}`}>
        Sinkron terakhir: {run ? dateTime(run.finished_at ?? run.started_at) : 'belum pernah'}{run && !ok ? ` · ${run.status}${run.error ? `: ${run.error}` : ''}` : ''} · otomatis tiap 5 menit
      </span>
      {canEdit ? <ActionForm action={refreshModule} submit="Muat Ulang Modul" inline /> : null}
    </div>
  );
}

export function ProductSelect({ name = 'product', all = false, required = true }: { name?: string; all?: boolean; required?: boolean }) {
  return (
    <select className="input" name={name} aria-label="Produk" required={required} defaultValue="">
      <option value="" disabled={!all}>{all ? 'Semua produk' : 'Pilih produk'}</option>
      {PRODUCTS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
    </select>
  );
}

export function ChannelSelect({ name = 'channel', optional = true }: { name?: string; optional?: boolean }) {
  return (
    <select className="input" name={name} aria-label="Kanal" defaultValue="">
      <option value="">{optional ? 'Kanal (opsional)' : 'Pilih kanal'}</option>
      {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export function Tabs({ base, tabs, active, keep = '' }: { base: string; tabs: { id: string; label: string }[]; active: string; keep?: string }) {
  return (
    <nav className="tabs" aria-label="Bagian">
      {tabs.map((t) => <Link key={t.id} href={`${base}?tab=${t.id}${keep}`} aria-current={active === t.id ? 'page' : undefined}>{t.label}</Link>)}
    </nav>
  );
}

export function Bar({ ratio }: { ratio: number | null }) {
  // Bar visual dibatasi lebar 100%, angka tetap menampilkan nilai aktual (bisa > 100%).
  const w = ratio == null ? 0 : Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div aria-hidden="true" style={{ height: 8, borderRadius: 4, background: 'var(--surface-3)', overflow: 'hidden', minWidth: 80 }}>
      <div style={{ width: `${w}%`, height: '100%', background: ratio != null && ratio >= 1 ? 'var(--pos, #16a34a)' : 'var(--s1)' }} />
    </div>
  );
}

export const Verify = ({ children }: { children: React.ReactNode }) => (
  <span className="tag" title="Perlu verifikasi terhadap dokumen/sumber">⚠ {children}</span>
);

// Panel sumber spreadsheet: link ke sheet, status sinkron terakhir, dan tombol sinkron sekarang.
// Data di bagian ini hanya bisa diubah di spreadsheet (form input manual sudah dihapus).
export async function SheetSources({ keys, canEdit }: { keys: string[]; canEdit: boolean }) {
  const srcs = await loadSheetSources(keys);
  const errs = srcs.filter((s) => s.last_status === 'error');
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2>Sumber data: Google Spreadsheet</h2>
        <p>Diubah di spreadsheet, masuk otomatis tiap 15 menit. Halaman ini hanya menampilkan.</p>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {srcs.map((s) => (
          <a key={s.key} className={`chip${s.last_status === 'ok' ? ' live' : ''}`} href={sheetUrl(s.spreadsheet_id)} target="_blank" rel="noreferrer"
            title={s.last_error ?? undefined}>
            {s.label} · {s.last_status === 'ok' ? `${s.last_rows ?? 0} baris · ${s.last_apply_at ? dateTime(s.last_apply_at) : '–'}` : s.last_status === 'error' ? 'gagal' : 'belum sinkron'}
          </a>
        ))}
        {canEdit ? <ActionForm action={syncSheets} submit="Sinkron spreadsheet" inline /> : null}
      </div>
      {errs.length ? (
        <div className="notice" role="alert">
          {errs.map((s) => <div key={s.key}><b>{s.label}</b>: {s.last_error}</div>)}
          <div className="small">Data terakhir yang berhasil tetap dipakai sampai sumbernya bisa dibaca lagi.</div>
        </div>
      ) : null}
    </section>
  );
}
