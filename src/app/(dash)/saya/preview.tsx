// Ditampilkan saat leader/akses penuh membuka portal seorang host lewat ?sebagai=KODE
export function PreviewBanner({ host }: { host: string }) {
  return <div className="notice" role="status">Pratinjau portal host <b>{host}</b>, hanya baca. Notifikasi tidak ditandai dibaca.</div>;
}
