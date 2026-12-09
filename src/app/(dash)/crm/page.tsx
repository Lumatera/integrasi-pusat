import { canEditModule, requirePage } from '@/lib/access';
import { Kpi } from '@/components/kpi';
import { DataTable } from '@/components/data-table';
import { ActionForm } from '@/components/action-form';
import { ErrorPanel, PageHead } from '@/components/page-head';
import { rpc } from '@/lib/db';
import { dateTime, int, pct, rp } from '@/lib/format';
import { parseFilters } from '@/lib/filters';
import { RULES, crmCommission, type CrmMonth } from '@/lib/crm-commission';
import { monthLabel, monthOf } from '../live/_lib/data';
import { saveCrmTarget } from './actions';

export default async function CrmKomisiPage({ searchParams }: PageProps<'/crm'>) {
  const me = await requirePage('crm', 'komisi');
  const f = parseFilters(await searchParams);
  const month = monthOf(f.to);
  let d: CrmMonth;
  try { d = await rpc<CrmMonth>('dash_crm_cs', { p_month: month }); } catch (e) { return <><PageHead title="Komisi CS" /><ErrorPanel error={e} /></>; }
  const c = crmCommission(d);
  const t = c.team;
  const missing: string[] = [];
  if (!c.hasMetrics) missing.push('metrik poin, lead, dan outbound dari Wacommerce');
  if (t.target == null) missing.push('target omzet tim');
  const rows = c.rows.map((r) => ({ ...r, lolosTxt: r.lolos ? 'Lolos' : 'Belum' }));
  return (
    <>
      <PageHead title="Komisi CS" desc={`Komisi tim CRM WhatsApp Commerce ${monthLabel(month)}: komisi omzet berjenjang (syarat poin, lead baru, outbound), bonus conversion, dan bonus growth, dikurangi potongan sistem 5%.`} bare />
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="small muted">Dihitung per bulan kalender: <b>{monthLabel(month)}</b> (bulan dari tanggal akhir filter). Omzet dari pesanan PAID Wacommerce menurut waktu bayar; poin, lead, dan outbound dari API metrik Wacommerce{d.synced_at ? `, tersinkron ${dateTime(d.synced_at)}` : ''}.</span>
      </div>
      {missing.length ? <div className="notice" role="status">Data belum lengkap: {missing.join(', ')}. Angka yang bergantung pada data itu tampil 0 atau kosong.</div> : null}
      <section className="kpis">
        <Kpi lead label="Omzet tim" cur={t.omzet} prev={t.omzetPrev} f="rp" note="pesanan PAID, tanpa ongkir" />
        <Kpi label="Target tim" cur={t.target} f="rp" />
        <Kpi label="Capaian" cur={t.capaian} f="pct" />
        <Kpi label="Lead baru tim" cur={t.leads} f="int" note={t.totalLeads == null ? undefined : `total lead kumulatif ${int(t.totalLeads, true)}`} />
        <Kpi label="Closing unik" cur={t.closing} f="int" />
        <Kpi label="Conversion tim" cur={t.conv} f="pct" note={`pengali ${t.pengali}`} />
        <Kpi label="Total komisi bersih" cur={c.totalPayout} f="rp" note="semua CS + leader" />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Rincian komisi per CS</h2>
          <p>Syarat lolos komisi omzet: poin ≥ {int(RULES.minPoin)}, lead baru ≥ {int(RULES.minLeads)}, outbound ≥ {int(RULES.minOutbound)}. Bonus conversion = poin × pengali conversion tim. Bonus growth 0,5% omzet bila growth ≥ 20% dan conversion tim ≥ 10%.</p>
        </div>
        <DataTable rows={rows} initialSort={{ key: 'omzet' }} cols={[
          { key: 'name', label: 'CS' },
          { key: 'orders', label: 'Pesanan', fmt: 'int' },
          { key: 'omzet', label: 'Omzet valid', fmt: 'rp' },
          { key: 'omzetPrev', label: 'Omzet bln lalu', fmt: 'rp' },
          { key: 'growth', label: 'Growth', fmt: 'pct' },
          { key: 'poin', label: 'Poin', fmt: 'int' },
          { key: 'leads', label: 'Lead baru', fmt: 'int' },
          { key: 'outbound', label: 'Outbound', fmt: 'int' },
          { key: 'lolosTxt', label: 'Syarat' },
          { key: 'tarif', label: 'Tarif', fmt: 'pct' },
          { key: 'komisiOmzet', label: 'Komisi omzet', fmt: 'rp' },
          { key: 'bonusConversion', label: 'Bonus conversion', fmt: 'rp' },
          { key: 'bonusGrowth', label: 'Bonus growth', fmt: 'rp' },
          { key: 'potongan', label: 'Potongan 5%', fmt: 'rp' },
          { key: 'bersih', label: 'Bersih', fmt: 'rp' },
          { key: 'ket', label: 'Keterangan' },
        ]} />
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Komisi leader ({c.leader.name})</h2>
          <p>Tarif omzet tim menurut capaian target: &lt; 65% → 0; &lt; 75% → 0,5%; &lt; 85% → 0,75%; &lt; 95% → 1%; ≥ 95% → 1,5%. Bonus conversion dari rata-rata poin CS yang punya omzet ({int(Math.round(c.leader.avgPoin))}).</p>
        </div>
        <section className="kpis">
          <Kpi label="Tarif" cur={c.leader.tarif} f="pct" />
          <Kpi label="Komisi omzet" cur={c.leader.komisiOmzet} f="rp" />
          <Kpi label="Bonus conversion" cur={c.leader.bonusConversion} f="rp" />
          <Kpi label="Bonus growth" cur={c.leader.bonusGrowth} f="rp" note={c.leader.growth == null ? undefined : `growth tim ${pct(c.leader.growth)}`} />
          <Kpi label="Bersih" cur={c.leader.bersih} f="rp" note={`bruto ${rp(c.leader.bruto, true)} − potongan ${rp(c.leader.potongan, true)}`} />
        </section>
      </section>
      {canEditModule(me, 'crm') ? (
        <section className="panel">
          <div className="panel-head"><h2>Target omzet tim</h2><p>Target bulanan untuk capaian dan tarif komisi leader.</p></div>
          <ActionForm action={saveCrmTarget} submit="Simpan target" inline>
            <input type="month" name="month" defaultValue={month} aria-label="Bulan" required />
            <input name="target" inputMode="numeric" defaultValue={t.target ?? ''} placeholder="Target omzet (Rp)" aria-label="Target omzet" required />
          </ActionForm>
        </section>
      ) : null}
    </>
  );
}
