'use client';

// Cetak via dialog browser; pilih "Simpan sebagai PDF" untuk ekspor PDF.
export function PrintButton() {
  return <button type="button" className="btn ghost no-print" onClick={() => window.print()}>Cetak / Simpan PDF</button>;
}
