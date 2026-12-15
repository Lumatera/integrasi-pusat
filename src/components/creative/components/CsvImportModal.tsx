'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Upload, X } from 'lucide-react';
import {
  ALL_CTAS,
  ALL_FORMATS,
  ALL_HOOK_CATEGORIES,
  ALL_PILLARS,
  ContentFormat,
  ContentPillar,
  CtaType,
  HookCategory,
  VideoRecord,
} from '../types/dashboard';
import { SCENTPLUS_PRODUCTS } from '../data/scentplusDataset';

interface CsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportVideos: (newVideos: VideoRecord[]) => void;
}

const SAMPLE_CSV = `id,title,videoUrl,publishDate,productName,pillar,hookCategory,hookOpening,format,cta,creativeAngle,views,interactions,productClicks,paidOrders,unitsSold,gmv,source
SC-2611-021,Baca Testi customer repeat order Warm Greatness ke-3,https://www.tiktok.com/@scentplus/video/7439001021,2026-11-28,Warm Greatness,Baca Testi,Social Proof,Baru beli bulan lalu sekarang sudah checkout botol ketiga!,Testi Compilation,Product-Focused,Repeat buyer screenshot + dry-down review,46200,3120,1980,58,64,9536000,official_video`;

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  isOpen,
  onClose,
  onImportVideos,
}) => {
  const [rawCsv, setRawCsv] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const downloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scentplus-tiktok-video-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawCsv(String(reader.result ?? ''));
      setError(null);
      setStatusMessage(`File ${file.name} berhasil dimuat. Klik Impor Data untuk memproses.`);
    };
    reader.readAsText(file);
  };

  const parseAndImport = () => {
    setError(null);
    setStatusMessage(null);

    const lines = rawCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      setError('CSV harus memiliki minimal 1 baris header dan 1 baris data video.');
      return;
    }

    const headers = lines[0].split(',').map((h) => h.trim());
    const idx = (name: string) => headers.indexOf(name);

    if (idx('id') === -1 || idx('title') === -1 || idx('views') === -1 || idx('gmv') === -1) {
      setError('Header CSV tidak lengkap. Pastikan kolom id, title, views, dan gmv tersedia (unduh template).');
      return;
    }

    const parsed: VideoRecord[] = [];
    let skippedNonOfficial = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      const sourceVal = idx('source') !== -1 ? cols[idx('source')] : 'official_video';
      if (sourceVal !== 'official_video') {
        skippedNonOfficial++;
        continue;
      }

      const productName = cols[idx('productName')] || 'Warm Greatness';
      const matchedProduct =
        SCENTPLUS_PRODUCTS.find(
          (p) => p.name.toLowerCase() === productName.toLowerCase()
        ) ?? SCENTPLUS_PRODUCTS[0];

      const pillarRaw = cols[idx('pillar')] as ContentPillar;
      const hookRaw = cols[idx('hookCategory')] as HookCategory;
      const formatRaw = cols[idx('format')] as ContentFormat;
      const ctaRaw = cols[idx('cta')] as CtaType;

      parsed.push({
        id: cols[idx('id')] || `SC-IMP-${i}`,
        title: cols[idx('title')] || 'Untitled Official Video',
        videoUrl: cols[idx('videoUrl')] || 'https://www.tiktok.com/@scentplus',
        publishDate: cols[idx('publishDate')] || '2026-11-28',
        productId: matchedProduct.id,
        productName: matchedProduct.name,
        pillar: ALL_PILLARS.includes(pillarRaw) ? pillarRaw : 'Baca Testi',
        hookCategory: ALL_HOOK_CATEGORIES.includes(hookRaw) ? hookRaw : 'Social Proof',
        hookOpening: cols[idx('hookOpening')] || cols[idx('title')] || '',
        format: ALL_FORMATS.includes(formatRaw) ? formatRaw : 'Talking Head',
        cta: ALL_CTAS.includes(ctaRaw) ? ctaRaw : 'Product-Focused',
        creativeAngle: cols[idx('creativeAngle')] || 'Seller Center CSV Import',
        views: Math.max(0, Number(cols[idx('views')]) || 0),
        interactions: Math.max(0, Number(cols[idx('interactions')]) || 0),
        productClicks: Math.max(0, Number(cols[idx('productClicks')]) || 0),
        paidOrders: Math.max(0, Number(cols[idx('paidOrders')]) || 0),
        unitsSold: Math.max(0, Number(cols[idx('unitsSold')]) || 0),
        gmv: Math.max(0, Number(cols[idx('gmv')]) || 0),
        replicatedCount: 0,
        source: 'official_video',
      });
    }

    if (parsed.length === 0) {
      setError('Tidak ada baris video resmi @scentplus yang valid untuk diimpor.');
      return;
    }

    onImportVideos(parsed);
    setStatusMessage(
      `${parsed.length} video resmi berhasil ditambahkan${
        skippedNonOfficial > 0 ? ` (${skippedNonOfficial} baris affiliate/LIVE diabaikan)` : ''
      }.`
    );
    setRawCsv('');
    setTimeout(() => onClose(), 900);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="csv-modal-title" className="text-base font-bold text-slate-900">
              Sync / Impor CSV TikTok Shop Video Analytics
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Otomatis memfilter hanya akun resmi @scentplus (baris affiliate dan LIVE diabaikan).
            </p>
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

        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            <div className="text-xs text-slate-700">
              Gunakan format CSV Seller Center + kolom tagging kreatif.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Unduh Template
              </button>
              <button
                type="button"
                onClick={() => {
                  setRawCsv(SAMPLE_CSV);
                  setError(null);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg"
              >
                Isi Contoh 1 Baris
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="csv-file-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Upload File CSV
            </label>
            <input
              id="csv-file-input"
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-slate-50 file:text-slate-800 hover:file:bg-slate-100"
            />
          </div>

          <div>
            <label htmlFor="csv-textarea" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Atau Paste Isi CSV Langsung
            </label>
            <textarea
              id="csv-textarea"
              rows={5}
              value={rawCsv}
              onChange={(e) => setRawCsv(e.target.value)}
              placeholder="Paste baris CSV di sini..."
              className="w-full p-3 text-xs tabular-nums-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-600 outline-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && (
            <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={parseAndImport}
            disabled={!rawCsv.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-45 rounded-lg transition-colors"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Impor Data Resmi
          </button>
        </div>
      </div>
    </div>
  );
};
