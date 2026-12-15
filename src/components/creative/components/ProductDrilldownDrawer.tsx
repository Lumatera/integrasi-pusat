'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { EnrichedVideo, ProductMetrics } from '../types/dashboard';
import { formatIdr, formatNumber, formatPct } from '../utils/analyticsEngine';
import { ActionBadge, DiagnosisPill } from './Badges';

interface ProductDrilldownDrawerProps {
  product: ProductMetrics | null;
  onClose: () => void;
  onSelectVideo: (video: EnrichedVideo) => void;
}

export const ProductDrilldownDrawer: React.FC<ProductDrilldownDrawerProps> = ({
  product,
  onClose,
  onSelectVideo,
}) => {
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  if (!product) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-product-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full shadow-xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-xs border border-slate-200/70 ${product.accentBg} ${product.accentText}`}
              aria-hidden="true"
            >
              {product.code}
            </div>
            <div>
              <h2 id="drawer-product-title" className="text-base font-bold text-slate-900">
                Drill-Down Produk: {product.productName}
              </h2>
              <p className="text-xs text-slate-500">{product.variant}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Product KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Total GMV</div>
              <div className="text-sm font-extrabold text-emerald-700 tabular-nums-mono mt-1">
                {formatIdr(product.gmv, true)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Units / Orders</div>
              <div className="text-sm font-extrabold text-slate-900 tabular-nums-mono mt-1">
                {formatNumber(product.unitsSold)} / {formatNumber(product.paidOrders)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Kontribusi GMV</div>
              <div className="text-sm font-extrabold text-slate-900 tabular-nums-mono mt-1">
                {formatPct(product.gmvContributionPct, 1)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase text-slate-500">Video Sales</div>
              <div className="text-sm font-extrabold text-slate-900 tabular-nums-mono mt-1">
                {product.salesGeneratingVideos} / {product.totalVideos}
              </div>
            </div>
          </div>

          {/* Drill-down: Product -> Video -> Hook / Pillar / Format / Angle */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Video Pendorong Sales ({product.videos.length} konten)
            </h3>

            {product.videos.length === 0 ? (
              <div className="border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                Belum ada video untuk produk ini pada periode yang dipilih.
              </div>
            ) : (
              product.videos.map((v) => (
                <div
                  key={v.id}
                  className="border border-slate-200/80 rounded-xl p-4 space-y-2.5 hover:border-slate-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500 tabular-nums-mono">
                        {v.id} • {v.publishDate}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectVideo(v);
                        }}
                        className="text-left text-sm font-bold text-slate-900 hover:text-emerald-700 mt-0.5"
                      >
                        {v.title}
                      </button>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-extrabold text-emerald-700 tabular-nums-mono">
                        {formatIdr(v.gmv, true)}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums-mono">
                        {v.unitsSold} unit • {v.paidOrders} order
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-700 font-medium">
                      Pillar: {v.pillar}
                    </span>
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-700 font-medium">
                      Hook: {v.hookCategory}
                    </span>
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-700 font-medium">
                      Format: {v.format}
                    </span>
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-700 font-medium">
                      CTA: {v.cta}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Creative Angle: </span>
                    {v.creativeAngle}
                  </p>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-3 tabular-nums-mono text-slate-600">
                      <span>Views: {formatNumber(v.views, true)}</span>
                      <span>CTR: {formatPct(v.productCtr)}</span>
                      <span>CVR: {formatPct(v.clickToOrderCvr)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <DiagnosisPill type={v.funnelDiagnosis} label={v.diagnosisTitle} />
                      <ActionBadge priority={v.actionPriority} />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
