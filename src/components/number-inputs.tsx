'use client';

import { useEffect } from 'react';

// Format angka Indonesia saat mengetik: titik = ribuan, koma = desimal (1.250.000 / 12.500,5).
// Berlaku untuk <input inputMode="numeric"> (bilangan bulat) dan <input data-format="decimal-id"> (boleh desimal).
// Server action sudah membaca format ini (titik dibuang, koma jadi desimal).
// Nomor identitas (rekening, HP) pakai data-format="plain": tetap keypad angka di ponsel, tanpa pemisah ribuan.
const SELECTOR = 'input[inputmode="numeric"]:not([data-format="plain"]), input[data-format="decimal-id"]';

export function formatIdNumber(raw: string, allowDecimal: boolean): string {
  const neg = raw.trim().startsWith('-');
  // Kolom bilangan bulat (target, biaya, stok): titik maupun koma dianggap pemisah ribuan, jadi
  // "300,000,000" atau "300.000.000" tetap 300 juta. Koma desimal hanya untuk kolom data-format="decimal-id".
  const [intPart, ...rest] = allowDecimal ? raw.replace(/[^\d,]/g, '').split(',') : [raw.replace(/\D/g, '')];
  const digits = intPart.replace(/^0+(?=\d)/, '');
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = allowDecimal && rest.length ? `,${rest.join('').slice(0, 4)}` : '';
  return (neg && digits ? '-' : '') + grouped + dec;
}

function allowsDecimal(el: HTMLInputElement) { return el.dataset.format === 'decimal-id'; }

// Nilai awal dari server berupa angka mentah ("12500.5" / "2000000000"): titik di sini berarti desimal
function initInput(el: HTMLInputElement) {
  if (el.dataset.nf === '1') return;
  el.dataset.nf = '1';
  const v = el.value.trim();
  if (!v) return;
  const dec = allowsDecimal(el);
  const normalized = /^-?\d+\.\d+$/.test(v) ? (dec ? v.replace('.', ',') : v.split('.')[0]) : v;
  el.value = formatIdNumber(normalized, dec);
}

export function reformatInput(el: HTMLInputElement) {
  const dec = allowsDecimal(el);
  const pos = el.selectionStart ?? el.value.length;
  const keep = dec ? /[^\d,]/g : /\D/g;
  const before = el.value.slice(0, pos).replace(keep, '').length; // posisi kursor dihitung dari jumlah angka
  const next = formatIdNumber(el.value, dec);
  if (next === el.value) return;
  el.value = next;
  let count = 0; let caret = next.length;
  for (let i = 0; i < next.length; i++) { if (dec ? /[\d,]/.test(next[i]) : /\d/.test(next[i])) count++; if (count >= before) { caret = i + 1; break; } }
  if (before === 0) caret = 0;
  try { el.setSelectionRange(caret, caret); } catch { /* jenis input tanpa kursor */ }
}

export function NumberInputs() {
  useEffect(() => {
    const scan = () => document.querySelectorAll<HTMLInputElement>(SELECTOR).forEach(initInput);
    scan();
    const onInput = (e: Event) => { const t = e.target; if (t instanceof HTMLInputElement && t.matches(SELECTOR)) reformatInput(t); };
    document.addEventListener('input', onInput, true);
    // Input yang muncul belakangan (pindah halaman, popover, form yang dibuka)
    // Dibatasi sekali per frame: grafik & tabel memicu banyak mutasi DOM
    let raf = 0;
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan(); }); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { document.removeEventListener('input', onInput, true); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
