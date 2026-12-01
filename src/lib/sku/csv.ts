// Parser CSV sederhana (RFC 4180: kutip ganda, koma di dalam kutip, baris baru di dalam kutip).
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Angka format Indonesia: titik = pemisah ribuan ("10.350" = 10350). Koma = desimal.
// Mengembalikan null bila bukan angka.
export function parseIdNumber(raw: string | undefined): number | null {
  if (raw == null) return null;
  const t = raw.trim().replace(/^rp\.?\s*/i, '');
  if (t === '') return null;
  if (!/^-?[\d.]+(,\d+)?$/.test(t)) return null;
  if (t.includes('.') && !/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export const isBlankRow = (r: string[]) => r.every((c) => c.trim() === '');
