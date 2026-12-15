'use client';

import React, { useMemo } from 'react';
import { RealDatasetPayload, VideoRecord } from '../types/dashboard';
import { formatNumber } from '../utils/analyticsEngine';

interface StatusDataSectionProps {
  meta: RealDatasetPayload['meta'] | undefined;
  dbMode: 'nocodb' | 'local';
  videos: VideoRecord[];
  lastUpdated: string;
}

type CoverageStatus = 'Tersedia' | 'Sebagian' | 'Belum tersedia';

interface CoverageRow {
  metric: string;
  status: CoverageStatus;
  note: string;
}

const STATUS_STYLE: Record<CoverageStatus, string> = {
  Tersedia: 'text-emerald-700',
  Sebagian: 'text-amber-700',
  'Belum tersedia': 'text-zinc-500',
};

// Cakupan metrik dibandingkan dengan brief IT. Status ini ditulis manual dan perlu diperbarui saat sumber bertambah.
const COVERAGE_ROWS: CoverageRow[] = [
  { metric: 'Views, klik produk, pesanan, GMV', status: 'Tersedia', note: 'Agregat per video dari TikTok Shop Open API' },
  { metric: 'Tag funnel TOFU / MOFU / BOFU', status: 'Sebagian', note: 'Dari koreksi tim, analisis AI dari caption dan CTA, atau keyword dan CTA. Belum divalidasi tim' },
  { metric: 'Retensi 3 detik dan persentase ditonton', status: 'Belum tersedia', note: 'Belum ada field di dataset' },
  { metric: 'Share dan save per 1.000 views', status: 'Belum tersedia', note: 'Belum ada field di dataset' },
  { metric: 'Snapshot 24 jam, 72 jam, 7 hari', status: 'Belum tersedia', note: 'Data hanya agregat periode' },
  { metric: 'Spend iklan, CPO, ROAS', status: 'Belum tersedia', note: 'Belum ada sumber spend' },
  { metric: 'Riwayat perubahan video', status: 'Belum tersedia', note: 'Belum ada log perubahan' },
];

export const StatusDataSection: React.FC<StatusDataSectionProps> = ({
  meta,
  dbMode,
  videos,
  lastUpdated,
}) => {
  const quality = useMemo(() => {
    const withoutProduct = videos.filter((v) => !v.productId).length;
    const withoutOrders = videos.filter((v) => (v.paidOrders ?? 0) === 0).length;
    const withoutViews = videos.filter((v) => (v.views ?? 0) === 0).length;
    return { withoutProduct, withoutOrders, withoutViews };
  }, [videos]);

  const rows: { label: string; value: string }[] = [
    { label: 'Sumber', value: meta?.source ?? 'Tidak diketahui' },
    {
      label: 'Periode data',
      value: meta ? `${meta.periodStart} s.d. ${meta.periodEnd}` : 'Tidak diketahui',
    },
    { label: 'Ditarik terakhir', value: meta?.pulledAt ?? 'Tidak diketahui' },
    { label: 'Sinkron tampilan', value: lastUpdated },
    { label: 'Mode data', value: dbMode === 'nocodb' ? 'NocoDB live' : 'Dataset lokal (cadangan)' },
    { label: 'Video terindeks', value: formatNumber(videos.length) },
  ];

  return (
    <section aria-labelledby="status-data-heading" className="space-y-4">
      <div>
        <h2 id="status-data-heading" className="text-xl font-bold tracking-tight text-zinc-900">
          Status Data
        </h2>
        <p className="text-xs text-zinc-500 mt-0.5">
          Kondisi sumber data, cakupan metrik, dan kualitas pencocokan. Halaman ini hanya untuk dibaca.
        </p>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 divide-zinc-100">
          {rows.map((row, i) => (
            <div
              key={row.label}
              className={`px-4 py-3.5 ${i % 3 !== 2 ? 'lg:border-r' : ''} ${
                i < 3 ? '' : 'sm:border-t'
              } border-zinc-100`}
            >
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {row.label}
              </dt>
              <dd className="text-sm text-zinc-900 mt-1 break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl shadow-xs">
        <div className="px-4 py-3 border-b border-zinc-200">
          <h3 className="text-sm font-semibold text-zinc-900">Cakupan metrik</h3>
        </div>
        <ul className="divide-y divide-zinc-100">
          {COVERAGE_ROWS.map((row) => (
            <li
              key={row.metric}
              className="px-4 py-3 grid grid-cols-1 sm:grid-cols-12 gap-x-4 gap-y-1 items-baseline"
            >
              <span className="sm:col-span-5 text-sm text-zinc-900">{row.metric}</span>
              <span className={`sm:col-span-2 text-xs font-semibold ${STATUS_STYLE[row.status]}`}>
                {row.status}
              </span>
              <span className="sm:col-span-5 text-xs text-zinc-500">{row.note}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs">
        <h3 className="text-sm font-semibold text-zinc-900">Kualitas pencocokan</h3>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-sm">
          <div>
            <dt className="text-xs text-zinc-500">Tanpa tautan produk</dt>
            <dd className="font-semibold text-zinc-900 tabular-nums-mono">
              {formatNumber(quality.withoutProduct)} video
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Tanpa pesanan dibayar</dt>
            <dd className="font-semibold text-zinc-900 tabular-nums-mono">
              {formatNumber(quality.withoutOrders)} video
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Tanpa views</dt>
            <dd className="font-semibold text-zinc-900 tabular-nums-mono">
              {formatNumber(quality.withoutViews)} video
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
};
