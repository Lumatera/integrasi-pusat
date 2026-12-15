import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { RULES, crmCommission } from '@/lib/crm-commission';
import type { CrmMonth } from '@/lib/crm-commission';

// PDF "Hasil Perhitungan Komisi CRM · Review Tim" untuk satu periode, mengikuti format dokumen review
// yang dipakai tim (satu bagian per halaman, A4 landscape). Font bawaan Helvetica hanya punya karakter
// Latin-1, jadi teks di sini memakai "-" dan ">=" (bukan tanda minus atau ≥ Unicode).

export interface Signer { role: string; name: string; email?: string | null }
export interface CrmPdfInput {
  month: string;
  d: CrmMonth;
  lock: { locked_by: string | null; locked_at: string } | null;
  signers: Signer[];
}

const INK = '#1f2d33';
const TEAL = '#0f6b5c';
const LINE = '#a9b7bf';
const HEAD = '#edf3f4';
const CARD = '#f3f7f7';
const MUTED = '#6b7c85';

const s = StyleSheet.create({
  page: { paddingVertical: 40, paddingHorizontal: 40, fontFamily: 'Helvetica', fontSize: 10, color: INK },
  title: { fontSize: 22, fontFamily: 'Helvetica-Bold', marginBottom: 8 },
  subtitle: { fontSize: 11, marginBottom: 18 },
  h2: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: TEAL, marginBottom: 10 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
  card: { width: '31.5%', marginRight: '1.7%', marginBottom: 10, padding: 12, backgroundColor: CARD, borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  cardLabel: { fontSize: 9.5, marginBottom: 8 },
  cardValue: { fontSize: 17, fontFamily: 'Helvetica-Bold' },
  meta: { fontSize: 10, marginBottom: 4 },
  b: { fontFamily: 'Helvetica-Bold' },
  table: { borderWidth: 1, borderColor: LINE, borderBottomWidth: 0, borderRightWidth: 0 },
  tr: { flexDirection: 'row' },
  cell: { borderRightWidth: 1, borderBottomWidth: 1, borderColor: LINE, paddingVertical: 7, paddingHorizontal: 8, justifyContent: 'center' },
  th: { fontFamily: 'Helvetica-Bold', backgroundColor: HEAD },
  sub: { fontSize: 8.5, color: INK, marginTop: 2 },
  signRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sign: { width: '23.5%', borderTopWidth: 1, borderColor: LINE, paddingTop: 8, alignItems: 'center' },
  foot: { fontSize: 9, color: MUTED, marginTop: 10 },
});

const money = (v: number | null | undefined) =>
  `Rp ${Number(v ?? 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctTxt = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? '-' : `${(v * 100).toLocaleString('id-ID', { maximumFractionDigits: digits })}%`;
const intTxt = (v: number | null | undefined) => (v == null ? '-' : String(Math.round(v)));
const wib = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));

type Col = { label: string; w: number; right?: boolean; bold?: boolean; shade?: boolean };
type Cell = string | { main: string; sub?: string };

function Table({ cols, rows }: { cols: Col[]; rows: Cell[][] }) {
  const cellStyle = (c: Col, head = false) => [
    s.cell, { width: `${c.w}%`, alignItems: c.right ? ('flex-end' as const) : ('flex-start' as const) },
    head ? s.th : c.shade ? { backgroundColor: HEAD } : {},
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
                {sub ? <Text style={s.sub}>{sub}</Text> : null}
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

function CrmPdf({ month, d, lock, signers }: CrmPdfInput) {
  const c = crmCommission(d);
  const t = c.team;
  const status = lock ? 'Final (terkunci)' : 'Draf';
  const leaderLabel = `${c.leader.name}`;
  const totalCs = c.rows.reduce((a, r) => a + r.bruto, 0);
  const growthTim = t.omzetPrev > 0 ? (t.omzet - t.omzetPrev) / t.omzetPrev : null;
  const signerAt = (i: number) => (i === 0 && lock ? `${wib(lock.locked_at)} WIB` : 'Belum dilakukan');
  const elig = (lolos: boolean) => (lolos ? 'Eligible' : 'Non eligible');
  const now = new Date().toISOString();

  const komisiRows: Cell[][] = [
    ...c.rows.map((r) => [
      { main: r.name.toUpperCase(), sub: `CS · ${elig(r.lolos)}` }, money(r.komisiOmzet), money(r.bonusConversion), money(r.bonusGrowth), money(r.bruto),
    ]),
    [{ main: leaderLabel.toUpperCase(), sub: `Leader · Tarif ${pctTxt(c.leader.tarif)}` }, money(c.leader.komisiOmzet), money(c.leader.bonusConversion), money(c.leader.bonusGrowth), money(c.leader.bruto)],
  ];
  const pphRows: Cell[][] = [
    ...c.rows.map((r) => [r.name.toUpperCase(), money(r.bruto), money(r.pph), money(r.bersih)]),
    [leaderLabel.toUpperCase(), money(c.leader.bruto), money(c.leader.pph), money(c.leader.bersih)],
  ];

  return (
    <Document title={`Hasil Perhitungan Komisi CRM ${month}`} author="Pusat Integrasi" creator="Pusat Integrasi">
      <Page size="A4" orientation="landscape" style={s.page}>
        <Text style={s.title}>Hasil Perhitungan Komisi CRM · Review Tim</Text>
        <Text style={s.subtitle}>Scentplus Business Control · Periode {month} · {status}</Text>
        <Text style={s.h2}>Ringkasan hasil perhitungan</Text>
        <View style={s.cards}>
          {[
            ['Total CS (Rp)', money(totalCs)],
            ['Total leader (Rp)', money(c.leader.bruto)],
            ['TOTAL KOMISI BRUTO (Rp)', money(c.totalBruto)],
            ['PPh 21 komisi 5% (Rp)', money(c.totalPph)],
            ['TOTAL KOMISI BERSIH (Rp)', money(c.totalPayout)],
          ].map(([label, value]) => (
            <View key={label} style={s.card}>
              <Text style={s.cardLabel}>{label}</Text>
              <Text style={s.cardValue}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={s.meta}><Text style={s.b}>Nomor referensi: </Text>CRM-{month}</Text>
        <Text style={s.meta}><Text style={s.b}>Status dokumen: </Text>{lock ? 'Final - angka dikunci, untuk persetujuan' : 'Untuk review tim - hasil perhitungan'}</Text>
        <Text style={s.meta}><Text style={s.b}>Dasar potongan: </Text>5% dari komisi bruto masing-masing CS dan leader; dibulatkan ke dua desimal.</Text>
      </Page>

      <Section title="Hasil komisi CS dan leader">
        <Table rows={komisiRows} cols={[
          { label: 'Penerima / status', w: 28 }, { label: 'Komisi omzet (Rp)', w: 16, right: true }, { label: 'Bonus conversion (Rp)', w: 19, right: true },
          { label: 'Bonus growth (Rp)', w: 17, right: true }, { label: 'Komisi bruto (Rp)', w: 20, right: true, bold: true, shade: true },
        ]} />
      </Section>

      <Section title="PPh 21 dan pembayaran bersih">
        <Table rows={pphRows} cols={[
          { label: 'Penerima', w: 28 }, { label: 'Komisi bruto (Rp)', w: 24.5, right: true }, { label: 'PPh 21 5% (Rp)', w: 22, right: true },
          { label: 'Komisi bersih (Rp)', w: 25.5, right: true, bold: true, shade: true },
        ]} />
      </Section>

      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.signRow}>
          {signers.map((g, i) => (
            <View key={g.role} style={s.sign}>
              <Text style={s.b}>{g.role}</Text>
              <Text style={{ color: MUTED, marginTop: 40, marginBottom: 40 }}>{i === 0 && lock ? 'Dikunci' : 'Menunggu'}</Text>
              <Text style={s.b}>{g.name}</Text>
              <Text style={{ marginTop: 6 }}>{signerAt(i)}</Text>
            </View>
          ))}
        </View>
      </Page>

      <Section title="Dasar perhitungan">
        <Table cols={[{ label: 'Keterangan', w: 58 }, { label: 'Nilai', w: 42 }]} rows={[
          ['Omzet CS peserta komisi (Rp)', money(t.omzet)],
          ['Omzet tim bulan lalu (Rp)', money(t.omzetPrev)],
          ['Target tim (Rp)', t.target == null ? 'Belum diisi' : money(t.target)],
          ['Lead baru tim', intTxt(t.leads)],
          ['Total closing unik', intTxt(t.closing)],
          ['Conversion tim', pctTxt(t.conv)],
          ['Pengali poin (angka)', String(t.pengali)],
          ['Pencapaian target tim', pctTxt(t.capaian)],
          ['Growth tim', pctTxt(growthTim)],
        ]} />
      </Section>

      <Section title="Omzet dan growth CS">
        <Table cols={[{ label: 'Nama', w: 32 }, { label: 'Pesanan', w: 12, right: true }, { label: 'Omzet (Rp)', w: 21, right: true }, { label: 'Omzet sebelumnya (Rp)', w: 23, right: true }, { label: 'Growth', w: 12 }]}
          rows={c.rows.map((r) => [r.name.toUpperCase(), intTxt(r.orders), money(r.omzet), money(r.omzetPrev), pctTxt(r.growth)])} />
      </Section>

      <Section title="Aktivitas CS">
        <Table cols={[{ label: 'Nama', w: 46 }, { label: 'Poin', w: 14 }, { label: 'Lead baru', w: 20 }, { label: 'Outbound', w: 20 }]}
          rows={c.rows.map((r) => [r.name.toUpperCase(), intTxt(r.poin), intTxt(r.leads), intTxt(r.outbound)])} />
      </Section>

      <Section title="Pemeriksaan kelayakan CS">
        <Table cols={[{ label: 'Nama', w: 34 }, { label: 'Tanpa pelanggaran', w: 22 }, { label: 'Tanpa komplain', w: 22 }, { label: 'Kelayakan', w: 22 }]}
          rows={c.rows.map((r) => [r.name.toUpperCase(), r.pelanggaran ? 'Tidak' : 'Ya', r.komplain ? 'Tidak' : 'Ya', elig(r.lolos)])} />
      </Section>

      <Section title="Tarif dan pemeriksaan hasil CS">
        <Table cols={[{ label: 'Nama', w: 22 }, { label: 'Tarif komisi omzet', w: 14 }, { label: 'Alasan kelayakan / catatan', w: 64 }]}
          rows={c.rows.map((r) => [r.name.toUpperCase(), pctTxt(r.tarif, 1), [r.ket ?? 'Memenuhi syarat kelayakan', r.catatan].filter(Boolean).join(' · ')])} />
        <Text style={s.foot}>
          Syarat lolos komisi omzet: poin {'>='} {RULES.minPoin.toLocaleString('id-ID')}, lead baru {'>='} {RULES.minLeads.toLocaleString('id-ID')}, outbound {'>='} {RULES.minOutbound.toLocaleString('id-ID')}, tanpa pelanggaran dan komplain.
          Tarif omzet: di bawah 15 jt 0%; di bawah 40 jt 1%; di bawah 65 jt 1,5%; di bawah 100 jt 2%; mulai 100 jt 2,5%.
        </Text>
      </Section>

      <Section title="Review hasil perhitungan">
        <Table cols={[{ label: 'Tahap', w: 50 }, { label: 'Nama / tanggal / catatan', w: 50 }]} rows={[
          ['Direview oleh', 'Belum direview'], ['Tanggal review', '-'], ['Catatan / koreksi hasil', '-'], ['Persetujuan hasil', 'Belum disetujui'],
        ]} />
        <View style={{ marginTop: 22 }}>
          <Text style={s.h2}>Penugasan reporting dan payment</Text>
          <Table cols={[{ label: 'Role', w: 22 }, { label: 'Nama', w: 36 }, { label: 'Email', w: 42 }]}
            rows={signers.map((g) => [g.role, g.name, g.email ?? '-'])} />
        </View>
      </Section>

      <Section title="Persetujuan komisi">
        <Table cols={[{ label: 'Tahap', w: 30 }, { label: 'Nama', w: 42 }, { label: 'Waktu (WIB)', w: 28 }]}
          rows={signers.map((g, i) => [g.role, g.name, signerAt(i)])} />
      </Section>

      <Section title="Sumber dan cakupan data">
        <Table cols={[{ label: 'Keterangan', w: 22 }, { label: 'Nilai', w: 78 }]} rows={[
          ['Sumber omzet', 'API Wacommerce lewat Pusat Integrasi: pesanan PAID dan COD yang ditangani CS, bulan dari tanggal pesanan (WIB).'],
          ['Basis omzet', 'Satu Order ID dihitung sekali. Omzet valid = total pembayaran - ongkir. Leader dan Admin tidak dihitung dalam omzet tim.'],
          ['Sumber metrik', `Poin, lead baru, dan outbound dari API Wacommerce${d.synced_at ? ` (tersinkron ${wib(d.synced_at)} WIB)` : ''}.`],
          ['Conversion tim', 'Closing unik dibagi lead baru tim; menentukan pengali bonus conversion.'],
          ['Isian manual', 'Target tim serta pemeriksaan pelanggaran dan komplain diisi leader di Pusat Integrasi.'],
        ]} />
      </Section>

      <Section title="Identitas dokumen">
        <Table cols={[{ label: 'Keterangan', w: 42 }, { label: 'Nilai', w: 58 }]} rows={[
          ['Perusahaan', 'Scentplus'],
          ['Periode', month],
          ['Status data', lock ? `Terkunci oleh ${lock.locked_by ?? '-'}` : 'Draf (data live)'],
          ['Dikunci pada', lock ? `${wib(lock.locked_at)} WIB` : '-'],
          ['Dibuat pada', `${wib(now)} WIB`],
          ['Mata uang', 'IDR'],
        ]} />
        <Text style={s.foot}>Dokumen untuk review dan pengajuan internal. Persetujuan dan pembayaran dicatat oleh tim terkait.</Text>
      </Section>
    </Document>
  );
}

export function renderCrmPdf(input: CrmPdfInput): Promise<Buffer> {
  return renderToBuffer(<CrmPdf {...input} />);
}
