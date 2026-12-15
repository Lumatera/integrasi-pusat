// Batas visibilitas data per role (keputusan 15 Des 2026):
//   developer/superadmin : semua data, semua aksi
//   ceo                  : semua data bisnis semua divisi (uang & komisi ikut); Sistem hanya baca; data pembeli tersamar
//   leader               : data divisinya, termasuk uang (HPP, margin, laba, komisi tim)
//   staff                : data operasional divisinya + komisi dirinya sendiri; tanpa HPP/margin/laba/komisi orang lain
//   data pribadi pembeli : lengkap hanya untuk divisi CRM (leader & staff) dan developer; selain itu tersamar
import type { Me } from './access';

type Who = Pick<Me, 'full' | 'ceo' | 'division' | 'divisionRole'>;

/** Melihat data semua divisi (Overview lengkap, Sistem hanya baca). */
export const seesAll = (me: Who) => me.full || me.ceo;
/** Angka sensitif: HPP, margin, laba, nilai stok, komisi orang lain. */
export const seesMoney = (me: Who) => me.full || me.ceo || me.divisionRole === 'leader';
/** Data pribadi pembeli tanpa disamarkan. */
export const seesPii = (me: Who) => me.full || me.division === 'crm';

// ---------- Penyamaran data pembeli ----------

/** "Budi Santoso" → "Bu** S******" */
export function maskName(v: string): string {
  return v.replace(/\p{L}[\p{L}'.-]*/gu, (w) => (w.length <= 2 ? `${w[0]}*` : w.slice(0, w.length > 3 ? 2 : 1) + '*'.repeat(w.length - (w.length > 3 ? 2 : 1))));
}

/** "6281234567889" → "6281*****889"; juga untuk ID chat "6281…@c.us". */
export function maskPhone(v: string): string {
  // Pemisah umum ikut dikenali: spasi, -, ., /, dan kurung — "(0812) 345.6789" tetap tertangkap.
  return v.replace(/\+?\(?\d[\d\s().\/-]{6,}\d/g, (m) => {
    const d = m.replace(/\D/g, '');
    return d.length < 8 ? m : `${d.slice(0, 4)}${'*'.repeat(d.length - 7)}${d.slice(-3)}`;
  });
}

/** "budi@mail.com" → "b***@mail.com" */
export const maskEmail = (v: string) => v.replace(/([^\s@])[^\s@]*@/g, (_, a) => `${a}***@`);

// Kunci yang pasti berisi data pribadi pembeli
const PERSON_KEY = /(customer|buyer|recipient|receiver|consignee|contact|push_?name|full_?name|nama_?(pelanggan|pembeli|customer)|^nama$|address|alamat|email)/i;
const PHONE_KEY = /(phone|hp|msisdn|whatsapp|wa_?(number|id)|telp|telepon|nomor|chat_?id|^from$|^to$|^jid$|^id$)/i;
// "name"/"nama" hanya disamarkan bila objeknya juga berisi nomor telepon (supaya nama produk tidak ikut tersamar)
const NAME_KEY = /^(name|nama|display_?name|title)$/i;

const phoneLike = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v).replace(/\D/g, '').length >= 8;

function maskString(key: string, v: string, hasPhone: boolean, inPerson = false): string {
  if (/email/i.test(key)) return maskEmail(v);
  // Kunci telepon: samarkan berdasarkan jumlah digit, apa pun formatnya.
  if (PHONE_KEY.test(key) && phoneLike(v)) { const d = v.replace(/\D/g, ''); return `${d.slice(0, 4)}${'*'.repeat(d.length - 7)}${d.slice(-3)}`; }
  if (inPerson || PERSON_KEY.test(key) || (hasPhone && NAME_KEY.test(key))) return maskEmail(maskPhone(maskName(v)));
  return maskEmail(maskPhone(v));   // teks bebas (isi chat, catatan): nomor & email di dalamnya ikut tersamar
}


/**
 * Samarkan data pribadi pembeli di hasil JSON (rekursif). Struktur tetap; angka biasa tetap.
 * - nomor di kunci telepon disamarkan walau tipenya number (jadi string tersamar)
 * - semua teks di bawah kunci orang (customer: { name, city, … }) ikut disamarkan (inPerson diwariskan ke anak)
 */
export function maskPii<T>(value: T, key = '', inPerson = false): T {
  if (typeof value === 'string') return maskString(key, value, false, inPerson) as T;
  if (typeof value === 'number') return (PHONE_KEY.test(key) && phoneLike(value) ? maskPhone(String(value)) : value) as T;
  if (Array.isArray(value)) return value.map((x) => maskPii(x, key, inPerson)) as T;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const hasPhone = Object.entries(obj).some(([k, v]) => PHONE_KEY.test(k) && phoneLike(v));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = typeof v === 'string' ? maskString(k, v, hasPhone, inPerson) : maskPii(v, k, inPerson || PERSON_KEY.test(k));
    }
    return out as T;
  }
  return value;
}

/** Payload Customer Happiness untuk akun ini: utuh bila boleh melihat data pembeli, selain itu disamarkan. */
export const piiFor = <T>(me: Who, payload: T): T => (seesPii(me) ? payload : maskPii(payload));
