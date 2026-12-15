import { Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';

// Komponen dasar dokumen PDF review (Komisi CS, Komisi Host): A4 landscape, satu bagian per halaman,
// tabel bergaris, kartu ringkasan, dan kolom tanda tangan. Warna aksen per dokumen lewat makeKit().
// Font bawaan Helvetica hanya punya karakter Latin-1: pakai "-" dan ">=" (bukan tanda minus atau ≥ Unicode).

export interface Signer { role: string; name: string; email?: string | null }
export interface Theme { accent: string; head: string; card: string; line: string; ink?: string; muted?: string }

export const money = (v: number | null | undefined) =>
  `Rp ${Number(v ?? 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const moneyOrDash = (v: number | null | undefined) => (v == null ? '-' : money(v));
export const pctTxt = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? '-' : `${(v * 100).toLocaleString('id-ID', { maximumFractionDigits: digits })}%`;
export const intTxt = (v: number | null | undefined) => (v == null ? '-' : Math.round(v).toLocaleString('id-ID'));
export const wib = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));

export type Col = { label: string; w: number; right?: boolean; bold?: boolean; shade?: boolean };
export type Cell = string | { main: string; sub?: string };

export function makeKit(t: Theme) {
  const INK = t.ink ?? '#1f2d33';
  const MUTED = t.muted ?? '#6b7c85';
  const s = StyleSheet.create({
    page: { paddingVertical: 40, paddingHorizontal: 40, fontFamily: 'Helvetica', fontSize: 10, color: INK },
    title: { fontSize: 22, fontFamily: 'Helvetica-Bold', marginBottom: 8 },
    subtitle: { fontSize: 11, marginBottom: 18 },
    h2: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: t.accent, marginBottom: 10 },
    cards: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
    card: { width: '31.5%', marginRight: '1.7%', marginBottom: 10, padding: 12, backgroundColor: t.card, borderWidth: 1, borderColor: t.line, borderRadius: 4 },
    card4: { width: '23.4%', marginRight: '1.6%', marginBottom: 10, padding: 12, backgroundColor: t.card, borderWidth: 1, borderColor: t.line, borderRadius: 4 },
    cardLabel: { fontSize: 9.5, marginBottom: 8 },
    cardValue: { fontSize: 17, fontFamily: 'Helvetica-Bold' },
    cardNote: { fontSize: 8.5, color: MUTED, marginTop: 6 },
    band: { height: 4, backgroundColor: t.accent, marginBottom: 18, width: 64 },
    meta: { fontSize: 10, marginBottom: 4 },
    b: { fontFamily: 'Helvetica-Bold' },
    table: { borderWidth: 1, borderColor: t.line, borderBottomWidth: 0, borderRightWidth: 0 },
    tr: { flexDirection: 'row' },
    cell: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: t.line, paddingVertical: 7, paddingHorizontal: 8, justifyContent: 'center' },
    th: { fontFamily: 'Helvetica-Bold', backgroundColor: t.head },
    sub: { fontSize: 8.5, color: INK, marginTop: 2 },
    signRow: { flexDirection: 'row', justifyContent: 'space-between' },
    sign: { width: '23.5%', borderTopWidth: 1, borderColor: t.line, paddingTop: 8, alignItems: 'center' },
    foot: { fontSize: 9, color: MUTED, marginTop: 10 },
    muted: { color: MUTED },
  });

  function Table({ cols, rows, dense }: { cols: Col[]; rows: Cell[][]; dense?: boolean }) {
    const cellStyle = (c: Col, head = false) => [
      s.cell, { width: `${c.w}%`, alignItems: c.right ? ('flex-end' as const) : ('flex-start' as const) },
      head ? s.th : c.shade ? { backgroundColor: t.head } : {},
      dense ? { paddingVertical: 4, fontSize: 9 } : {},
    ];
    return (
      <View style={s.table}>
        <View style={s.tr} fixed>
          {cols.map((c) => <View key={c.label} style={cellStyle(c, true)}><Text>{c.label}</Text></View>)}
        </View>
        {rows.map((r, i) => (
          <View key={i} style={s.tr} wrap={false}>
            {r.map((v, j) => {
              const c = cols[j];
              const main = typeof v === 'string' ? v : v.main;
              const sub = typeof v === 'string' ? undefined : v.sub;
              return (
                <View key={j} style={cellStyle(c)}>
                  <Text style={c.bold ? s.b : undefined}>{main}</Text>
                  {sub ? <Text style={[s.sub, dense ? { fontSize: 7.5, marginTop: 1 } : {}]}>{sub}</Text> : null}
                </View>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
      <Page size="A4" orientation="landscape" style={s.page}>
        <Text style={s.h2}>{title}</Text>
        {children}
      </Page>
    );
  }

  // Kolom tanda tangan: status di tengah, nama dan waktu di bawah garis
  function Signatures({ signers, statusOf, timeOf }: { signers: Signer[]; statusOf: (i: number) => string; timeOf: (i: number) => string }) {
    return (
      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.signRow}>
          {signers.map((g, i) => (
            <View key={g.role} style={s.sign}>
              <Text style={s.b}>{g.role}</Text>
              <Text style={[s.muted, { marginTop: 40, marginBottom: 40 }]}>{statusOf(i)}</Text>
              <Text style={s.b}>{g.name}</Text>
              <Text style={{ marginTop: 6 }}>{timeOf(i)}</Text>
            </View>
          ))}
        </View>
      </Page>
    );
  }

  return { s, Table, Section, Signatures };
}
