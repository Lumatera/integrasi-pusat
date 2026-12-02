// Tampil seketika saat pindah halaman, sementara data halaman tujuan dimuat di server.
export default function Loading() {
  return (
    <div className="stack" aria-busy="true" aria-live="polite">
      <div className="skel skel-title" />
      <div className="kpis">{Array.from({ length: 4 }, (_, i) => <div key={i} className="kpi"><div className="skel skel-line" /><div className="skel skel-big" /></div>)}</div>
      <div className="panel"><div className="skel skel-block" /></div>
      <span className="small muted">Memuat data…</span>
    </div>
  );
}
