'use client';

// Cetak via dialog browser; pilih "Simpan sebagai PDF" untuk ekspor PDF (nama file = judul halaman).
export function PrintButton({ label = 'Cetak / Simpan PDF' }: { label?: string }) {
  return <button type="button" className="btn no-print" onClick={() => window.print()}>{label}</button>;
}
