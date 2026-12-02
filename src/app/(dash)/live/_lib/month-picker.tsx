// Pilihan bulan (GET ?bulan=YYYY-MM). Halaman host/komisi/pengaturan berbasis bulan, bukan rentang tanggal.
export function MonthPicker({ month, path }: { month: string; path: string }) {
  return (
    <form method="get" action={path} className="row" style={{ gap: 8 }}>
      <label className="small muted" htmlFor="bulan">Bulan</label>
      <input id="bulan" type="month" name="bulan" defaultValue={month} />
      <button className="btn ghost" type="submit">Tampilkan</button>
    </form>
  );
}
