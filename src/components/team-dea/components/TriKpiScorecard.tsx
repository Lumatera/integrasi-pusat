'use client';

import { useActionState, useMemo, useState } from 'react';
import { saveTriKpiAction } from '@/app/(dash)/happiness/actions';
import { scoreTriKpi, TRI_CAP, TRI_GROWTH_MIN, withTriDefaults, type TriKpiInput } from '@/lib/happiness/tri-kpi';
import type { WacommerceOrderRecord } from '../services/crmDataSource';
import { computeTriKpiActuals } from '../services/happinessDataSource';
import { formatCurrencyIDR } from '../utils/formatters';

type Props = {
  orders: WacommerceOrderRecord[];
  months: Record<string, Partial<TriKpiInput>>;
  canEdit: boolean;
};

const wibMonth = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
const prevMonthOf = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 2, 1));
  return d.toISOString().slice(0, 7);
};
const fmt = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('id-ID'));
const pctTxt = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);

function Field({ name, label, value, hint, decimal }: { name: string; label: string; value?: number | null; hint?: string; decimal?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-2xs font-medium text-slate-600">
      {label}
      <input
        name={name}
        defaultValue={decimal ? (value == null ? '' : String(value).replace('.', ',')) : fmt(value)}
        inputMode={decimal ? 'decimal' : 'numeric'}
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-200"
      />
      {hint && <span className="text-[10px] font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export function TriKpiScorecard({ orders, months, canEdit }: Props) {
  // Komisi dihitung untuk bulan yang sudah selesai → default bulan lalu (Desember dibuka = November).
  const [month, setMonth] = useState(() => prevMonthOf(wibMonth()));
  const [state, action, pending] = useActionState(saveTriKpiAction, undefined);

  const act = useMemo(() => computeTriKpiActuals(orders, month), [orders, month]);
  const prevAct = useMemo(() => computeTriKpiActuals(orders, prevMonthOf(month)), [orders, month]);
  const prevAuto = prevAct.revenue || null;
  const input = useMemo(() => withTriDefaults(months[month], prevAct), [months, month, prevAct]);
  const res = useMemo(() => scoreTriKpi(input, act, prevAuto), [input, act, prevAuto]);
  const saved = !!months[month];

  const groups = ['Revenue Attribution', 'Traffic Acquisition', 'Total Campaign', 'Paid Promote', 'Engagement & Activation'] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex flex-col gap-1 text-2xs font-medium text-slate-600">
          Bulan penilaian
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          />
        </label>
        <div className="flex gap-3">
          <div className="rounded-xl border border-emerald-200 bg-[#e6f4ee] px-4 py-2 text-right">
            <div className="text-2xs font-semibold text-[#127a60]">Total skor KPI</div>
            <div className="text-xl font-bold tabular-nums text-[#0d5c48]">
              {res.total.toLocaleString('id-ID')} <span className="text-xs font-semibold text-[#127a60]">/ {TRI_CAP * 100}</span>
            </div>
            {res.bobotTerisi < 100 && (
              <div className="text-[10px] text-[#127a60]">Data terisi {res.bobotTerisi} dari 100 bobot</div>
            )}
          </div>
          <div className={`rounded-xl border px-4 py-2 text-right ${res.growthEligible ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}>
            <div className="text-2xs font-semibold text-slate-600">Bonus growth (≥{TRI_GROWTH_MIN * 100}% MoM)</div>
            <div className={`text-sm font-bold ${res.growthEligible ? 'text-emerald-700' : 'text-slate-700'}`}>
              {res.growthEligible == null ? 'Belum bisa dihitung' : res.growthEligible ? 'Eligible' : 'Tidak eligible'}
            </div>
            <div className="text-[10px] tabular-nums text-slate-500">
              Growth {res.growth == null ? '—' : `${(res.growth * 100).toFixed(1).replace('.', ',')}%`} · nominal ditentukan manajemen
            </div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-700">
          <thead className="bg-slate-50 text-slate-600 text-2xs uppercase tracking-wider font-semibold border-b border-slate-200">
            <tr>
              <th scope="col" className="py-3 px-4">KPI</th>
              <th scope="col" className="py-3 px-3 text-right">Bobot</th>
              <th scope="col" className="py-3 px-3">Target</th>
              <th scope="col" className="py-3 px-3 text-right">Actual</th>
              <th scope="col" className="py-3 px-3 text-right">Capaian</th>
              <th scope="col" className="py-3 px-4 text-right">Skor</th>
            </tr>
          </thead>
          {groups.map((g) => {
            const rows = res.rows.filter((r) => r.group === g);
            const sub = rows.reduce((a, r) => a + (r.skor ?? 0), 0);
            const bobot = rows.reduce((a, r) => a + r.bobot, 0);
            return (
              <tbody key={g} className="divide-y divide-slate-100 border-b border-slate-200">
                {rows.length > 1 && (
                  <tr className="bg-slate-50/60">
                    <td className="py-2 px-4 font-bold text-slate-900">{g}</td>
                    <td className="py-2 px-3 text-right font-semibold tabular-nums">{bobot}%</td>
                    <td colSpan={3} />
                    <td className="py-2 px-4 text-right font-mono font-bold text-slate-900">{(Math.round(sub * 10) / 10).toLocaleString('id-ID')}</td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50/60 transition">
                    <td className={`py-2.5 px-4 ${rows.length > 1 ? 'pl-8 text-slate-700' : 'font-bold text-slate-900'}`}>
                      {r.name}
                      {r.note && <span className="ml-2 text-[10px] font-medium text-amber-600">{r.note}</span>}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{r.bobot}%</td>
                    <td className="py-2.5 px-3 tabular-nums">{r.target}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[#127a60] tabular-nums">{r.actual}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{pctTxt(r.ratio)}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-800">
                      {r.skor == null ? '—' : r.skor.toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="text-2xs text-slate-500">
        Skor = min(Actual ÷ Target, 120%) × Bobot. Actual revenue, chat, dan campaign dihitung otomatis dari order ber-campaign resmi
        (sama dengan tabel Performa Seluruh Campaign; Meta Ads dan tanpa atribusi tidak dihitung). Data dashboard {month}: {act.leads} leads, {act.paid} paid.
        Paid revenue adalah bagian dari total revenue, tidak dihitung dua kali. ROAS di bawah minimum diberi skor 0.
      </p>

      {canEdit ? (
        <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5" open={!saved}>
          <summary className="cursor-pointer text-xs font-bold text-slate-900">
            Isian KPI {month} {saved ? '' : `(belum disimpan, target = actual ${prevMonthOf(month)})`}
          </summary>
          <form key={month} action={action} className="mt-3 space-y-4">
            <input type="hidden" name="month" value={month} />
            <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <legend className="mb-1 text-2xs font-bold text-slate-700">Target</legend>
              <Field name="targetRevenue" label="Target revenue (Rp)" value={input.targetRevenue} hint={`Actual ${prevMonthOf(month)}: ${formatCurrencyIDR(prevAct.revenue)}`} />
              <Field name="targetChats" label="Target chat" value={input.targetChats} hint={`Actual ${prevMonthOf(month)}: ${prevAct.chats}`} />
              <Field name="targetCampaigns" label="Target campaign" value={input.targetCampaigns} hint={`Actual ${prevMonthOf(month)}: ${prevAct.campaigns}`} />
              <Field name="prevRevenue" label="Revenue bulan lalu (Rp)" value={input.prevRevenue} hint={`Kosong = otomatis (${prevAuto ? formatCurrencyIDR(prevAuto) : 'tidak ada data'})`} />
            </fieldset>
            <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <legend className="mb-1 text-2xs font-bold text-slate-700">Campaign (nilai evaluator, %)</legend>
              <Field name="planningPct" label="Planning (0–120%)" value={input.planningPct} />
              <Field name="trackingPct" label="Tracking & evaluasi (0–120%)" value={input.trackingPct} />
            </fieldset>
            <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <legend className="mb-1 text-2xs font-bold text-slate-700">Paid promote</legend>
              <Field name="adSpend" label="Ad spend aktual (Rp)" value={input.adSpend} hint="Uji Rp200.000/hari" />
              <Field name="paidRevenue" label="Revenue dari iklan (Rp)" value={input.paidRevenue} />
              <Field name="paidLeads" label="Leads dari iklan" value={input.paidLeads} />
              <Field name="cplTarget" label="Target CPL (Rp)" value={input.cplTarget} hint="Kosong = CPL tidak dinilai" />
              <Field name="roasTarget" label="Target ROAS (×)" value={input.roasTarget} decimal />
              <Field name="roasMin" label="ROAS minimum (×)" value={input.roasMin} decimal />
              <Field name="efficiencyPct" label="Efisiensi budget, evaluator (0–120%)" value={input.efficiencyPct} />
            </fieldset>
            <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <legend className="mb-1 text-2xs font-bold text-slate-700">Engagement (rencana vs realisasi aktivitas)</legend>
              <Field name="community_plan" label="Scentplus Club, rencana" value={input.community.plan} />
              <Field name="community_actual" label="Scentplus Club, realisasi" value={input.community.actual} />
              <Field name="social_plan" label="Sosial media, rencana" value={input.social.plan} />
              <Field name="social_actual" label="Sosial media, realisasi" value={input.social.actual} />
              <Field name="cta_plan" label="CTA campaign, rencana" value={input.cta.plan} />
              <Field name="cta_actual" label="CTA campaign, realisasi" value={input.cta.actual} />
            </fieldset>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg bg-[#127a60] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0d5c48] disabled:opacity-60"
              >
                {pending ? 'Menyimpan…' : 'Simpan isian KPI'}
              </button>
              {state?.ok && <span className="text-2xs font-medium text-emerald-700">{state.ok}</span>}
              {state?.error && <span className="text-2xs font-medium text-red-600">{state.error}</span>}
            </div>
          </form>
        </details>
      ) : (
        <p className="text-2xs text-slate-500">Isian manual (paid promote, evaluator, engagement) hanya bisa diubah leader divisi.</p>
      )}
    </div>
  );
}
