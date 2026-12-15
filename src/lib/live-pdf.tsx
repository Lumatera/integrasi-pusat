import { Document, Page, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { LEADER_RULES, SHIFT_WAJIB_DEFAULT, WORK_TYPE_LABEL, liveCommissionMonth, shiftWajib, type LiveMonthInput, type WorkType } from '@/lib/live-commission';
import { intTxt, makeKit, money, moneyOrDash, pctTxt, wib, type Cell, type Signer } from '@/lib/pdf-kit';

// PDF "Hasil Perhitungan Komisi Live · Review Tim" untuk satu bulan. Angka dihitung dengan
// liveCommissionMonth() yang sama dengan halaman Komisi Live. Live belum punya fitur kunci,
// jadi dokumen selalu berstatus draf (data live).

export interface LivePdfInput {
  month: string;
  d: Omit<LiveMonthInput, 'hosts'> & { hosts: { code: string; name: string | null; work_type?: string | null }[] };
  signers: Signer[];
}

const { s, Table, Section, Signatures } = makeKit({ accent: '#a3245b', head: '#f7ecf1', card: '#fbf5f8', line: '#d8bfca' });

const ratio = (v: number | null | undefined) => (v == null ? '-' : v.toLocaleString('id-ID', { maximumFractionDigits: 2 }));
const SRC: Record<string, string> = { manual: 'manual', histori: 'histori', belum: 'belum' };

function LivePdf({ month, d, signers }: LivePdfInput) {
  const { c, tg, wtOf, ads, lead } = liveCommissionMonth(d);
  const sm = c.summary;
  const p = d.params;
  const now = new Date().toISOString();
  const nameOf = new Map(d.hosts.map((h) => [h.code, h.name]));
  const tipe = (h: string) => { const wt = wtOf.get(h) as WorkType | null; return wt ? WORK_TYPE_LABEL[wt] ?? wt : 'Tipe belum diatur'; };
  const who = (h: string, extra?: string) => ({ main: h.toUpperCase(), sub: [nameOf.get(h), extra].filter(Boolean).join(' · ') || undefined });
  const totalOmzet = c.rows.reduce((t, r) => t + r.totalOmzet, 0);
  // Host berkomisi di atas, Part-Time di bawah; dalam tiap kelompok urut total komisi
  const rows = [...c.rows].sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.total ?? -1) - (a.total ?? -1));
  const signerAt = () => 'Belum dilakukan';

  const cards: [string, string, string?][] = [
    ['Total omzet live', money(totalOmzet), 'TikTok + Shopee, semua host'],
    ['Total dasar organik', money(sm.totalDasar), 'omzet dikurangi biaya iklan'],
    ['Target divisi', moneyOrDash(sm.targetDivisi), sm.targetDivisi == null ? 'belum diisi' : undefined],
    ['Capaian divisi', pctTxt(sm.capDiv), sm.faktor == null ? undefined : `faktor divisi ${ratio(sm.faktor)}`],
    ['Komisi host', money(sm.totalDibayar), `utama ${money(sm.totalUtama)} + bonus ${money(sm.totalBonus)}`],
    ['Komisi leader', lead.dibayar == null ? '-' : money(lead.total), `${lead.rows.length} leader${lead.dipotong ? ', dibatasi sisa anggaran' : ''}`],
    ['TOTAL DIBAYAR', money(sm.totalDibayar + lead.total), `host + leader, dari anggaran ${money(sm.anggaran)}`],
    ['Sisa anggaran', money(lead.sisaAkhir), `plafon ${pctTxt(p.plafon_total)} dari dasar`],
  ];

  const missing: string[] = [];
  if (tg.division == null) missing.push('target divisi');
  if (ads?.sp_total == null) missing.push('biaya iklan Shopee');
  if (ads?.tt_total == null) missing.push('biaya iklan TikTok');
  if (!d.attendance.length) missing.push('kehadiran host');

  const komisiRows: Cell[][] = rows.map((r) => [
    who(r.host, `${tipe(r.host)}${r.eligible ? '' : ' · tanpa komisi'}`),
    money(r.dasar), pctTxt(r.capaian), ratio(r.pengali), moneyOrDash(r.komisiUtama), moneyOrDash(r.bonus), moneyOrDash(r.total),
  ]);
  komisiRows.push([{ main: 'TOTAL' }, money(sm.totalDasar), pctTxt(sm.capDiv), ratio(sm.faktor), money(sm.totalUtama), money(sm.totalBonus), money(sm.totalDibayar)]);

  return (
    <Document title={`Hasil Perhitungan Komisi Live ${month}`} author="Pusat Integrasi" creator="Pusat Integrasi">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.band} />
        <Text style={s.title}>Hasil Perhitungan Komisi Live · Review Tim</Text>
        <Text style={s.subtitle}>Scentplus Live Commerce · Periode {month} · Draf (data live)</Text>
        <View style={s.cards}>
          {cards.map(([label, value, note]) => (
            <View key={label} style={s.card4}>
              <Text style={s.cardLabel}>{label}</Text>
              <Text style={[s.cardValue, { fontSize: 14 }]}>{value}</Text>
              {note ? <Text style={s.cardNote}>{note}</Text> : null}
            </View>
          ))}
        </View>
        <Text style={s.meta}><Text style={s.b}>Nomor referensi: </Text>LIVE-{month}</Text>
        <Text style={s.meta}><Text style={s.b}>Status dokumen: </Text>Untuk review tim - angka mengikuti data live saat diunduh</Text>
        <Text style={s.meta}><Text style={s.b}>Rumus: </Text>komisi utama = dasar organik x tarif {pctTxt(p.tarif_utama)} x pengali capaian x faktor divisi; ditambah bonus kehadiran.</Text>
        {missing.length ? <Text style={[s.meta, { color: '#a3245b' }]}><Text style={s.b}>Data belum lengkap: </Text>{missing.join(', ')}. Komisi yang bergantung pada data itu tertulis &quot;-&quot;.</Text> : null}
      </Page>

      <Section title="Komisi per host">
        <Table dense rows={komisiRows} cols={[
          { label: 'Host / tipe', w: 22 }, { label: 'Dasar organik (Rp)', w: 15, right: true }, { label: 'Capaian', w: 9, right: true }, { label: 'Pengali', w: 8, right: true },
          { label: 'Komisi utama (Rp)', w: 15, right: true }, { label: 'Bonus hadir (Rp)', w: 14, right: true }, { label: 'Total (Rp)', w: 17, right: true, bold: true, shade: true },
        ]} />
        <Text style={s.foot}>Part-Time tidak menerima komisi; omzetnya tetap dihitung ke capaian divisi. Angka dibulatkan ke bawah per host.</Text>
      </Section>

      <Section title="Komisi leader">
        <Table rows={[
          ...lead.rows.map((r): Cell[] => [{ main: r.name.toUpperCase(), sub: 'Leader Live' }, pctTxt(r.tarif), moneyOrDash(r.utama), moneyOrDash(r.bonus), moneyOrDash(r.hitung), moneyOrDash(r.dibayar)]),
          [{ main: 'TOTAL' }, '', '', '', moneyOrDash(lead.perLeader == null ? null : lead.perLeader * lead.rows.length), money(lead.total)],
        ]} cols={[
          { label: 'Leader', w: 24 }, { label: 'Tarif', w: 10, right: true }, { label: 'Komisi capaian (Rp)', w: 17, right: true },
          { label: 'Bonus disiplin (Rp)', w: 16, right: true }, { label: 'Hasil hitung (Rp)', w: 16, right: true }, { label: 'Dibayar (Rp)', w: 17, right: true, bold: true, shade: true },
        ]} />
        <Text style={s.foot}>
          Tiap leader menerima jumlah penuh dari kinerja divisi. Tarif dari capaian divisi: di bawah 70% = 0; di bawah 85% = 0,05%; di bawah 100% = 0,1%; mulai 100% = 0,15% dari total dasar organik.
          Bonus disiplin {pctTxt(LEADER_RULES.bonusRate)} dari dasar bila rata-rata kehadiran host Full-Time dan Freelance minimal {pctTxt(LEADER_RULES.minKehadiran, 0)} (saat ini {pctTxt(lead.avgHadir)}).
          Dibayar dari sisa anggaran setelah komisi host ({money(sm.sisa)}); bila tidak cukup, sisa dibagi rata.{lead.dipotong ? ' Bulan ini hasil hitung melebihi sisa anggaran, jadi dibayar sebatas sisa.' : ''}
        </Text>
      </Section>

      <Signatures signers={signers} statusOf={() => 'Menunggu'} timeOf={signerAt} />

      <Section title="Dasar perhitungan">
        <Table cols={[{ label: 'Keterangan', w: 58 }, { label: 'Nilai', w: 42 }]} rows={[
          ['Tarif komisi utama', pctTxt(p.tarif_utama)],
          ['Target divisi TikTok (Rp)', moneyOrDash(tg.divTikTok)],
          ['Target divisi Shopee (Rp)', moneyOrDash(tg.divShopee)],
          ['Capaian divisi (dasar organik / target)', pctTxt(sm.capDiv)],
          ['Faktor divisi (di bawah 100% memakai faktor bawah)', `${ratio(sm.faktor)} (faktor bawah ${ratio(p.faktor_divisi_bawah)})`],
          ['Plafon anggaran total / bonus', `${pctTxt(p.plafon_total)} / ${pctTxt(p.plafon_bonus)} dari dasar`],
          ['Anggaran maksimal / plafon bonus (Rp)', `${money(sm.anggaran)} / ${money(sm.plafonBonus)}`],
          ['Biaya iklan live TikTok (Rp)', ads?.tt_total == null ? 'Belum ada' : `${money(ads.tt_total)} (${ads.tt_source ?? '-'})`],
          ['Biaya iklan Shopee (Rp)', ads?.sp_total == null ? 'Belum ada' : `${money(ads.sp_total)} (${ads.sp_source === 'manual' ? 'manual' : 'Shopee Ads, otomatis'})`],
          ['Komisi leader (per leader)', `tarif ${pctTxt(lead.tarif)} dari dasar + bonus disiplin; dari sisa anggaran setelah host`],
          ['Shift wajib per bulan', `Full-Time ${p.shift_wajib_tipe?.full_time ?? SHIFT_WAJIB_DEFAULT.full_time} · Freelance ${p.shift_wajib_tipe?.freelance ?? SHIFT_WAJIB_DEFAULT.freelance} · Part-Time minimal ${shiftWajib(p, 'part_time')}`],
        ]} />
      </Section>

      <Section title="Omzet dan dasar organik per host">
        <Table dense cols={[
          { label: 'Host', w: 19 }, { label: 'Omzet TikTok (Rp)', w: 14, right: true }, { label: 'Iklan TikTok (Rp)', w: 13, right: true }, { label: 'Omzet Shopee (Rp)', w: 14, right: true },
          { label: 'Iklan Shopee (Rp)', w: 13, right: true }, { label: 'Omzet total (Rp)', w: 13.5, right: true }, { label: 'Dasar organik (Rp)', w: 13.5, right: true, bold: true, shade: true },
        ]} rows={c.rows.map((r) => [who(r.host), money(r.ttOmzet), money(r.ttBiaya), money(r.spOmzet), moneyOrDash(r.spAds), money(r.totalOmzet), money(r.dasar)])} />
        <Text style={s.foot}>Iklan TikTok dibagi menurut porsi omzet TikTok, kecuali host dengan input biaya sendiri. Iklan Shopee dibagi menurut porsi omzet Shopee.</Text>
      </Section>

      <Section title="Target dan capaian host">
        <Table dense cols={[{ label: 'Host', w: 24 }, { label: 'Target host (Rp)', w: 20, right: true }, { label: 'Sumber TikTok / Shopee', w: 20 }, { label: 'Capaian', w: 12, right: true }, { label: 'Pengali', w: 12, right: true }, { label: 'Tipe', w: 12 }]}
          rows={c.rows.map((r) => {
            const t = tg.perHost[r.host];
            return [who(r.host), moneyOrDash(r.target), t ? `${SRC[t.srcTT] ?? t.srcTT} / ${SRC[t.srcSP] ?? t.srcSP}` : '-', pctTxt(r.capaian), ratio(r.pengali), tipe(r.host)];
          })} />
        <Text style={s.foot}>
          Target host: isian manual, atau sisa target divisi dibagi menurut rata-rata porsi organik 3 bulan sebelumnya (histori).
          Pengali: capaian di bawah 50% = 0; di bawah 80% = 0,5; di bawah 100% = 0,8; mulai 100% = 1.
        </Text>
      </Section>

      <Section title="Kehadiran dan bonus hadir">
        <Table dense cols={[{ label: 'Host', w: 19 }, { label: 'Tipe', w: 11 }, { label: 'Hadir / wajib', w: 11, right: true }, { label: 'Kehadiran', w: 10, right: true }, { label: 'Tarif bonus', w: 10, right: true }, { label: 'Lembur', w: 8, right: true }, { label: 'Catatan', w: 31 }]}
          rows={c.rows.map((r) => [who(r.host), tipe(r.host), `${r.hadir == null ? '-' : intTxt(r.hadir)} / ${r.wajib}`, pctTxt(r.kehadiran), pctTxt(r.tarifHadir), r.lembur == null ? '-' : intTxt(r.lembur), r.warningHadir ?? '-'])} />
        <Text style={s.foot}>
          Tarif bonus dari kehadiran (hadir / shift wajib): di bawah 80% = 0; di bawah 90% = 0,1%; di bawah 100% = 0,15%; 100% = 0,2% dari dasar organik.
          Part-Time: shift di atas minimal dihitung lembur.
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
          rows={signers.map((g) => [g.role, g.name, signerAt()])} />
      </Section>

      <Section title="Sumber dan cakupan data">
        <Table cols={[{ label: 'Keterangan', w: 22 }, { label: 'Nilai', w: 78 }]} rows={[
          ['Sumber omzet', 'API TikTok Shop dan Shopee lewat Pusat Integrasi: sesi live per bulan kalender (WIB), mata uang IDR.'],
          ['Pemetaan host', 'Sesi ke host: koreksi manual leader, lalu jadwal spreadsheet, lalu nama host di judul sesi.'],
          ['Biaya iklan', 'TikTok dan Shopee Ads otomatis dari API; leader bisa mengganti dengan isian manual.'],
          ['Kehadiran', 'Dari check-in host yang sudah disetujui leader, atau isian leader di Pengaturan Live.'],
          ['Isian manual', 'Target divisi dan target host serta parameter komisi diisi leader di Pengaturan Live.'],
        ]} />
      </Section>

      <Section title="Identitas dokumen">
        <Table cols={[{ label: 'Keterangan', w: 42 }, { label: 'Nilai', w: 58 }]} rows={[
          ['Perusahaan', 'Scentplus'],
          ['Divisi', 'Live Commerce'],
          ['Periode', month],
          ['Status data', 'Draf (data live)'],
          ['Jumlah host', `${c.rows.length} (${c.rows.filter((r) => r.eligible).length} berkomisi)`],
          ['Dibuat pada', `${wib(now)} WIB`],
          ['Mata uang', 'IDR'],
        ]} />
        <Text style={s.foot}>Dokumen untuk review dan pengajuan internal. Persetujuan dan pembayaran dicatat oleh tim terkait.</Text>
      </Section>
    </Document>
  );
}

export function renderLivePdf(input: LivePdfInput): Promise<Buffer> {
  return renderToBuffer(<LivePdf {...input} />);
}
