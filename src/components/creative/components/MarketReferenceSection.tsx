'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { TikTokEmbedPlayer, TikTokThumbnail } from './TikTokPreview';
import {
  INITIAL_MARKET_REFERENCES,
  MARKET_CATEGORY_BENCHMARKS,
  MarketReference,
  parseKalodataVideoCsv,
} from '../data/marketReferences';
import { formatIdr, formatNumber } from '../utils/analyticsEngine';
import {
  deleteMarketReferenceFromNocoDB,
  fetchMarketReferencesFromNocoDB,
  upsertMarketReferencesToNocoDB,
} from '../utils/nocodbClient';

const STORAGE_KEY = 'scentplus_market_refs_v1';

type SortBy = 'revenue' | 'views' | 'gpm';
type RefStatus = MarketReference['status'];

const STATUS_STYLE: Record<RefStatus, string> = {
  Baru: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  'Siap Brief': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Sudah Adaptasi': 'bg-zinc-900 text-white border-zinc-900',
};

function loadMarketRefs(): MarketReference[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MarketReference[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback to initial
  }
  return INITIAL_MARKET_REFERENCES;
}

function safeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export const MarketReferenceSection: React.FC = () => {
  const [refs, setRefs] = useState<MarketReference[]>(loadMarketRefs);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortBy>('revenue');
  const [query, setQuery] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);

  const [newUrl, setNewUrl] = useState('');
  const [newCreator, setNewCreator] = useState('');
  const [newCategory, setNewCategory] = useState('Unisex Fragrance');
  const [newHook, setNewHook] = useState('');
  const [newIdea, setNewIdea] = useState('');
  const [previewItem, setPreviewItem] = useState<MarketReference | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const initialRefsRef = useRef(refs);

  useEffect(() => {
    let cancelled = false;
    fetchMarketReferencesFromNocoDB<MarketReference>()
      .then((remote) => {
        if (cancelled) return;
        if (remote.length > 0) {
          setRefs(remote);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(remote));
          } catch {
            // ignore
          }
        } else {
          upsertMarketReferencesToNocoDB(initialRefsRef.current).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = (next: MarketReference[], changedItems?: MarketReference[]) => {
    setRefs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
    if (changedItems && changedItems.length > 0) {
      upsertMarketReferencesToNocoDB(changedItems).catch(() => {});
    }
  };

  const categories = useMemo(() => {
    const set = new Set(refs.map((r) => r.productCategory).filter(Boolean));
    return ['ALL', ...Array.from(set)];
  }, [refs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return refs
      .filter((r) => (categoryFilter === 'ALL' ? true : r.productCategory === categoryFilter))
      .filter((r) =>
        q
          ? r.title.toLowerCase().includes(q) ||
            r.creatorHandle.toLowerCase().includes(q) ||
            r.productTitle.toLowerCase().includes(q) ||
            r.hookNote.toLowerCase().includes(q) ||
            r.adaptationIdea.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => {
        if (sortBy === 'views') return b.views - a.views;
        if (sortBy === 'gpm') return b.gpmIdr - a.gpmIdr;
        return b.revenueIdr - a.revenueIdr;
      });
  }, [refs, categoryFilter, query, sortBy]);

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let text = '';
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      text = firstSheet ? XLSX.utils.sheet_to_csv(wb.Sheets[firstSheet]) : '';
    } else {
      text = await file.text();
    }
    const imported = parseKalodataVideoCsv(text);
    e.target.value = '';

    if (imported.length === 0) {
      setNotice('Format file tidak dikenali. Pastikan export dari tab Video di Kalodata (.xlsx atau .csv).');
      setTimeout(() => setNotice(null), 4000);
      return;
    }

    const existingMap = new Map(refs.map((r) => [r.id, r]));
    let added = 0;
    let updated = 0;
    const mergedImported: MarketReference[] = [];
    for (const item of imported) {
      const prev = existingMap.get(item.id);
      if (prev) {
        const mergedItem = {
          ...item,
          hookNote: prev.hookNote || item.hookNote,
          adaptationIdea: prev.adaptationIdea || item.adaptationIdea,
          status: prev.status,
        };
        existingMap.set(item.id, mergedItem);
        mergedImported.push(mergedItem);
        updated++;
      } else {
        existingMap.set(item.id, item);
        mergedImported.push(item);
        added++;
      }
    }
    persist(Array.from(existingMap.values()), mergedImported);
    setNotice(`Impor Kalodata selesai & sinkron ke NocoDB: ${added} baru, ${updated} diperbarui.`);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = newUrl.trim();
    if (!trimmedUrl) return;
    const matchId = trimmedUrl.match(/\/video\/(\d+)/);
    const id = matchId?.[1] || `manual-${Date.now()}`;
    const creator = newCreator.trim().replace(/^@/, '') || 'kompetitor';

    const item: MarketReference = {
      id,
      title: newHook.trim() || `Referensi @${creator}`,
      creatorHandle: creator,
      duration: '-',
      publishDate: new Date().toISOString().slice(0, 10),
      revenueIdr: 0,
      itemSold: 0,
      views: 0,
      gpmIdr: 0,
      adViewRatio: '-',
      productTitle: '-',
      productCategory: newCategory,
      tiktokUrl: trimmedUrl,
      hookNote: newHook.trim(),
      adaptationIdea: newIdea.trim(),
      status: 'Baru',
    };

    persist([item, ...refs.filter((r) => r.id !== id)], [item]);
    setNewUrl('');
    setNewCreator('');
    setNewHook('');
    setNewIdea('');
    setShowAddForm(false);
    setNotice('Referensi manual ditambahkan & sinkron ke NocoDB.');
    setTimeout(() => setNotice(null), 2600);
  };

  const updateRefField = (id: string, patch: Partial<MarketReference>) => {
    const next = refs.map((r) => (r.id === id ? { ...r, ...patch } : r));
    const updatedItem = next.find((r) => r.id === id);
    persist(next, updatedItem ? [updatedItem] : undefined);
  };

  const deleteRef = (id: string) => {
    persist(refs.filter((r) => r.id !== id));
    deleteMarketReferenceFromNocoDB(id).catch(() => {});
  };

  return (
    <section aria-labelledby="market-ref-heading" className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 id="market-ref-heading" className="text-xl font-bold tracking-tight text-zinc-900">
            Referensi Market &amp; Kompetitor
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Bank video kompetitor dari Kalodata (organik 0% ads) untuk riset hook, pola brief, dan adaptasi ke @scentplus
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={handleImportCsv}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-50 rounded-lg transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            Impor Kalodata (.xlsx/.csv)
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Tambah Link
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {/* Market Benchmark Strip from Kalodata Fragrance Category */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {MARKET_CATEGORY_BENCHMARKS.map((b) => {
          const videoShare = b.revenueIdr > 0 ? (b.videoRevenueIdr / b.revenueIdr) * 100 : 0;
          return (
            <div key={b.category} className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-xs">
              <div className="text-[11px] font-semibold text-zinc-500 truncate">{b.category}</div>
              <div className="text-base font-bold text-zinc-900 tabular-nums-mono mt-1">
                {formatIdr(b.revenueIdr, true)}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span className="text-zinc-500">Video {videoShare.toFixed(0)}%</span>
                <span
                  className={`font-semibold tabular-nums-mono ${
                    b.growthPct >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {b.growthPct >= 0 ? '+' : ''}
                  {b.growthPct.toFixed(1)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Manual Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManual}
          className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs space-y-3"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-700">
            Tambah Referensi Video Manual
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="url"
              required
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://www.tiktok.com/@akun/video/..."
              className="px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
            />
            <input
              type="text"
              value={newCreator}
              onChange={(e) => setNewCreator(e.target.value)}
              placeholder="Handle creator (mis. @parfumcowok4)"
              className="px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
            >
              <option value="Unisex Fragrance">Unisex Fragrance</option>
              <option value="Men's Fragrance">Men&apos;s Fragrance</option>
              <option value="Women's Fragrance">Women&apos;s Fragrance</option>
              <option value="Fragrance Sets">Fragrance Sets</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={newHook}
              onChange={(e) => setNewHook(e.target.value)}
              placeholder="Catatan hook / pola video"
              className="px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
            />
            <input
              type="text"
              value={newIdea}
              onChange={(e) => setNewIdea(e.target.value)}
              placeholder="Ide adaptasi untuk @scentplus"
              className="px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              Simpan Referensi
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white border border-zinc-200 rounded-xl p-3 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white font-semibold'
                    : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {cat === 'ALL' ? `Semua (${refs.length})` : cat}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari creator, hook, produk..."
              className="pl-8 pr-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none w-52"
            />
          </div>
          <select
            aria-label="Urutkan referensi"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-700"
          >
            <option value="revenue">Urut: Revenue Tertinggi</option>
            <option value="views">Urut: Views Tertinggi</option>
            <option value="gpm">Urut: GPM Tertinggi</option>
          </select>
        </div>
      </div>

      {/* Reference List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center text-xs text-zinc-500">
            Tidak ada referensi yang cocok dengan filter saat ini.
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="bg-white border border-zinc-200 rounded-xl p-4 shadow-xs space-y-3"
            >
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                <div className="flex items-start gap-3.5 min-w-0">
                  <TikTokThumbnail
                    videoUrl={item.tiktokUrl}
                    videoCode={`@${item.creatorHandle.slice(0, 6)}`}
                    title={item.title}
                    coverUrl={`/covers/${item.id}.jpg`}
                    onClick={() => setPreviewItem(item)}
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-zinc-900">@{item.creatorHandle}</span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-500 tabular-nums-mono">{item.duration}</span>
                      <span className="text-zinc-300">·</span>
                      <span className="text-zinc-500">{item.productCategory}</span>
                      <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Ad {item.adViewRatio}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-zinc-900 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-zinc-500 truncate" title={item.productTitle}>
                      Produk: {item.productTitle}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400">Revenue</div>
                    <div className="text-sm font-bold text-emerald-700 tabular-nums-mono">
                      {formatIdr(item.revenueIdr, true)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400">Views</div>
                    <div className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                      {formatNumber(item.views, true)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400">GPM</div>
                    <div className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                      {formatIdr(item.gpmIdr, true)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400">Terjual</div>
                    <div className="text-sm font-semibold text-zinc-900 tabular-nums-mono">
                      {formatNumber(item.itemSold)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Editable Hook & Adaptation Notes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-zinc-100">
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Hook &amp; Pola Video
                  </span>
                  <input
                    type="text"
                    value={item.hookNote}
                    onChange={(e) => updateRefField(item.id, { hookNote: e.target.value })}
                    placeholder="Catat hook 3 detik awal / alasan video ini konversi..."
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Ide Adaptasi @scentplus
                  </span>
                  <input
                    type="text"
                    value={item.adaptationIdea}
                    onChange={(e) => updateRefField(item.id, { adaptationIdea: e.target.value })}
                    placeholder="Tulis rencana adaptasi ke SKU Scentplus..."
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:border-emerald-600 outline-none"
                  />
                </label>
              </div>

              {/* Footer Links & Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <div className="flex items-center gap-3">
                  {(() => {
                    const tiktokHref = safeHttpUrl(item.tiktokUrl);
                    const kalodataHref = safeHttpUrl(item.kalodataUrl);
                    return (
                      <>
                        {tiktokHref ? (
                          <a
                            href={tiktokHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-900"
                          >
                            Buka TikTok <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-zinc-400">Link TikTok tidak valid</span>
                        )}
                        {kalodataHref && (
                          <a
                            href={kalodataHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900"
                          >
                            Kalodata <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Status adaptasi"
                    value={item.status}
                    onChange={(e) =>
                      updateRefField(item.id, { status: e.target.value as RefStatus })
                    }
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md border ${
                      STATUS_STYLE[item.status]
                    }`}
                  >
                    <option value="Baru">Baru</option>
                    <option value="Siap Brief">Siap Brief</option>
                    <option value="Sudah Adaptasi">Sudah Adaptasi</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => deleteRef(item.id)}
                    aria-label="Hapus referensi"
                    className="p-1.5 rounded-md text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Preview Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Preview Video Referensi"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-xl border border-zinc-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-zinc-900 truncate">
                  @{previewItem.creatorHandle} · {previewItem.duration}
                </div>
                <div className="text-[11px] text-zinc-500 truncate">{previewItem.title}</div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Tutup preview"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4">
              <TikTokEmbedPlayer
                videoUrl={previewItem.tiktokUrl}
                title={previewItem.title}
                label={`Referensi @${previewItem.creatorHandle}`}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
