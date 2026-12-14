'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  Fingerprint,
  ShoppingBag,
  CalendarClock,
  MapPin,
  MessageCircle,
  Layers,
  Award,
  Package,
  UserCheck,
  AlertCircle,
  Link2,
} from 'lucide-react';
import {
  CdpCustomer360Profile,
  fetchCdpProfile,
  updateCustomerBuyerType,
} from '../services/cdpService';
import { LiveChatIntent } from '../types';
import { formatCurrencyIDR, formatDateWIB, formatNumber } from '../utils/formatters';

interface Customer360DrawerProps {
  phone: string | null;
  fallbackName?: string;
  onClose: () => void;
  onOpenInLiveChat?: (intent: LiveChatIntent) => void;
  onBuyerTypeChanged?: () => void;
}

function getSegmentBadgeClass(tone: string): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-300';
    case 'sky':
      return 'bg-sky-50 text-sky-800 border-sky-300';
    case 'teal':
      return 'bg-teal-50 text-teal-800 border-teal-300';
    case 'rose':
      return 'bg-rose-50 text-rose-800 border-rose-300';
    case 'amber':
      return 'bg-amber-50 text-amber-800 border-amber-300';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}

export const Customer360Drawer: React.FC<Customer360DrawerProps> = ({
  phone,
  fallbackName,
  onClose,
  onOpenInLiveChat,
  onBuyerTypeChanged,
}) => {
  const [profile, setProfile] = useState<CdpCustomer360Profile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isTogglingBuyerType, setIsTogglingBuyerType] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderChannelTab, setOrderChannelTab] = useState<
    'all' | 'wacommerce' | 'shopee' | 'tiktok'
  >('all');

  const handleToggleBuyerType = async () => {
    if (!profile || isTogglingBuyerType) return;
    const nextType = profile.rfm.statusMatrix?.isReseller ? 'retail' : 'reseller';
    setIsTogglingBuyerType(true);
    try {
      await updateCustomerBuyerType(profile.phone, nextType);
      const refreshed = await fetchCdpProfile(profile.phone);
      setProfile(refreshed);
      onBuyerTypeChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah tipe buyer');
    } finally {
      setIsTogglingBuyerType(false);
    }
  };

  const [prevPhone, setPrevPhone] = useState<string | null>(phone);
  if (prevPhone !== phone) {
    setPrevPhone(phone);
    setOrderChannelTab('all');
    if (!phone) {
      setProfile(null);
      setIsLoading(false);
      setErrorMsg(null);
    } else {
      setIsLoading(true);
      setErrorMsg(null);
    }
  }

  useEffect(() => {
    if (!phone) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phone, onClose]);

  useEffect(() => {
    if (!phone) return;
    const controller = new AbortController();
    fetchCdpProfile(phone, controller.signal)
      .then((p) => setProfile(p))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat profil CDP 360°');
      })
      .finally(() => setIsLoading(false));

    return () => controller.abort();
  }, [phone]);

  if (!phone) return null;

  const itemsByOrder = new Map<string, CdpCustomer360Profile['items']>();
  if (profile) {
    for (const it of profile.items) {
      const arr = itemsByOrder.get(it.OrderId) || [];
      arr.push(it);
      itemsByOrder.set(it.OrderId, arr);
    }
  }

  const classifyOrderChannel = (ch: string): 'shopee' | 'tiktok' | 'wacommerce' => {
    const low = String(ch || '').toLowerCase();
    if (low.includes('shopee')) return 'shopee';
    if (low.includes('tiktok')) return 'tiktok';
    return 'wacommerce';
  };

  const ordersList = profile?.orders || [];
  const waOrdersCount = ordersList.filter((o) => classifyOrderChannel(o.Channel) === 'wacommerce').length;
  const shopeeOrdersCount = ordersList.filter((o) => classifyOrderChannel(o.Channel) === 'shopee').length;
  const tiktokOrdersCount = ordersList.filter((o) => classifyOrderChannel(o.Channel) === 'tiktok').length;
  const histChannelsLower = (profile?.historicalSummary?.channels || []).map((c) => c.toLowerCase());
  const hasShopeeHist = histChannelsLower.some((c) => c.includes('shopee'));
  const hasTiktokHist = histChannelsLower.some((c) => c.includes('tiktok'));

  const filteredOrders =
    orderChannelTab === 'all'
      ? ordersList
      : ordersList.filter((o) => classifyOrderChannel(o.Channel) === orderChannelTab);

  const showHistoricalCard = Boolean(
    profile?.historicalSummary &&
      (orderChannelTab === 'all' ||
        (orderChannelTab === 'shopee' && hasShopeeHist) ||
        (orderChannelTab === 'tiktok' && hasTiktokHist))
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 w-full max-w-2xl bg-slate-50 h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              aria-hidden="true"
              className="w-11 h-11 rounded-2xl bg-[#127a60] text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs"
            >
              {(profile?.name || fallbackName || 'CS')
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('') || 'CS'}
            </div>
            <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-[#127a60] border border-emerald-200 text-3xs font-mono font-bold">
                <Fingerprint className="w-3 h-3" />
                <span>{profile?.oneId || `SCP-${phone}`}</span>
              </span>
              {profile?.rfm.statusMatrix && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-3xs font-bold ${
                    profile.rfm.statusMatrix.isReseller
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                      : 'bg-slate-100 text-slate-700 border-slate-300'
                  }`}
                >
                  <span>{profile.rfm.statusMatrix.buyerType}</span>
                </span>
              )}
              {profile && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-3xs font-bold ${getSegmentBadgeClass(
                    profile.rfm.segmentBadge
                  )}`}
                >
                  <Award className="w-3 h-3" />
                  <span>{profile.rfm.segment}</span>
                </span>
              )}
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-1.5 truncate">
              {profile?.name || fallbackName || phone}
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-2xs text-slate-500 mt-0.5">
              <span className="font-mono">{profile?.phone || phone}</span>
              {(profile?.city || profile?.province) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-slate-400" />
                  {[profile.city, profile.province].filter(Boolean).join(', ')}
                </span>
              )}
              {profile?.activeYears && <span>Aktif: {profile.activeYears}</span>}
            </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0"
            aria-label="Tutup Customer 360°"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading ? (
            <div className="space-y-3 animate-pulse">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-20 bg-white rounded-xl border border-slate-200" />
                ))}
              </div>
              <div className="h-24 bg-white rounded-xl border border-slate-200" />
              <div className="h-44 bg-white rounded-xl border border-slate-200" />
            </div>
          ) : errorMsg ? (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-4 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : profile ? (
            <>
              {/* 4-Dimension Multi-Tag Customer Status Matrix */}
              {profile.rfm.statusMatrix && (
                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-3xs uppercase tracking-wide font-bold text-slate-400">
                        Customer Status Matrix (Multi-Dimensi)
                      </div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {profile.rfm.statusMatrix.personaLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isTogglingBuyerType}
                      onClick={handleToggleBuyerType}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 text-3xs font-semibold text-slate-600 transition disabled:opacity-50"
                      title="Koreksi manual status B2B Reseller / B2C Retail di NocoDB"
                    >
                      {isTogglingBuyerType
                        ? 'Menyimpan...'
                        : profile.rfm.statusMatrix.isReseller
                        ? 'Ubah ke B2C Retail'
                        : 'Tandai B2B Reseller'}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                      <div className="text-3xs text-slate-400">1. Tipe Buyer</div>
                      <div
                        className={`text-2xs font-bold mt-0.5 ${
                          profile.rfm.statusMatrix.isReseller
                            ? 'text-indigo-700'
                            : 'text-slate-800'
                        }`}
                      >
                        {profile.rfm.statusMatrix.buyerType}
                      </div>
                      <div className="text-3xs text-slate-400 font-mono">
                        ~{profile.rfm.avgQtyPerOrder ?? 0} pcs/ord
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                      <div className="text-3xs text-slate-400">2. Lifecycle</div>
                      <div className="text-2xs font-bold text-emerald-700 mt-0.5">
                        {profile.rfm.statusMatrix.lifecycle}
                      </div>
                      <div className="text-3xs text-slate-400 font-mono">
                        {profile.totalOrder}x order
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                      <div className="text-3xs text-slate-400">3. Spend Tier</div>
                      <div className="text-2xs font-bold text-amber-700 mt-0.5">
                        {profile.rfm.statusMatrix.spendTier}
                      </div>
                      <div className="text-3xs text-slate-400 font-mono">
                        {formatCurrencyIDR(profile.totalBelanjaRp)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                      <div className="text-3xs text-slate-400">4. Aktivitas</div>
                      <div className="text-2xs font-bold text-sky-700 mt-0.5">
                        {profile.rfm.statusMatrix.activityStatus}
                      </div>
                      <div className="text-3xs text-slate-400 font-mono">
                        {profile.rfm.recencyDays} hr lalu
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* KPI Metrics Strip (R4 ElevateX Bento Accent: 1 Solid Focal + 3 Soft Tinted Cards) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#127a60] text-white rounded-2xl p-3.5 shadow-xs">
                  <div className="text-3xs text-emerald-50/90 font-semibold">Lifetime Value (CLV)</div>
                  <div className="text-base font-bold text-white font-mono mt-1.5 tabular-nums">
                    {formatCurrencyIDR(profile.totalBelanjaRp)}
                  </div>
                  <div className="text-3xs text-emerald-50/85 mt-1">
                    AOV: {formatCurrencyIDR(profile.rfm.aov)}
                  </div>
                </div>

                <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80">
                  <div className="text-3xs text-slate-500 font-semibold">Frekuensi &amp; Recency</div>
                  <div className="text-base font-bold text-slate-900 font-mono mt-1.5 tabular-nums">
                    {formatNumber(profile.totalOrder)}x Order
                  </div>
                  <div className="text-3xs text-slate-500 mt-1">
                    {profile.rfm.recencyDays} hari sejak order terakhir
                  </div>
                </div>

                <div className="bg-emerald-50/60 rounded-2xl p-3.5 border border-emerald-200/70">
                  <div className="text-3xs text-emerald-900/80 font-semibold">Customer Health</div>
                  <div className="text-base font-bold text-[#0D5C48] font-mono mt-1.5 tabular-nums">
                    {profile.rfm.healthScore} / 100
                  </div>
                  <div className="text-3xs text-emerald-800/80 mt-1 font-mono">
                    R:{profile.rfm.rScore} · F:{profile.rfm.fScore} · M:{profile.rfm.mScore}
                  </div>
                </div>

                <div className="bg-amber-50/60 rounded-2xl p-3.5 border border-amber-200/70">
                  <div className="text-3xs text-amber-900/80 font-semibold">Prediksi Isi Ulang</div>
                  <div className="text-base font-bold text-amber-900 font-mono mt-1.5 tabular-nums">
                    {profile.predictedRefillDate ? formatDateWIB(profile.predictedRefillDate) : '-'}
                  </div>
                  <div className="text-3xs text-amber-800/80 mt-1 truncate">
                    {profile.topScentFamily}
                  </div>
                </div>
              </div>

              {/* Next-Best-Action Playbook */}
              <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-2xs font-bold text-emerald-950">
                    <Award className="w-3.5 h-3.5 text-[#127a60]" aria-hidden="true" />
                    <span>Next-Best-Action (Rekomendasi CDP)</span>
                  </div>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    {profile.rfm.nextBestAction}
                  </p>
                </div>
                {onOpenInLiveChat && (
                  <button
                    type="button"
                    onClick={() => {
                      const firstName = profile.name.split(' ')[0] || 'Kak';
                      onOpenInLiveChat({
                        waId: profile.phone,
                        name: profile.name,
                        draftMessage: `Halo Kak ${firstName} 👋\n\nTerima kasih sudah menjadi pelanggan setia Scentplus! Kami lihat Kakak suka aroma *${profile.topScentFamily}* (${profile.favoriteProduct || 'koleksi Scentplus'}). Khusus minggu ini ada penawaran spesial repeat order untuk Kakak. Mau aku spill detailnya, Kak? ✨`,
                      });
                      onClose();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-2xs font-semibold shrink-0 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Follow Up di Live Chat</span>
                  </button>
                )}
              </div>

              {/* Identity Graph & Fragrance Affinity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 space-y-2">
                  <div className="flex items-center gap-1.5 text-2xs font-bold text-slate-800">
                    <Link2 className="w-3.5 h-3.5 text-[#127a60]" />
                    <span>Identity Graph (OneID)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.identities.map((idn) => (
                      <span
                        key={idn.IdentityKey}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-3xs font-medium text-slate-700"
                        title={`Confidence: ${idn.ConfidenceScore}%`}
                      >
                        <span className="font-bold text-[#127a60]">{idn.IdentityType}</span>
                        <span className="font-mono text-slate-600">{idn.IdentityValue}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 space-y-2">
                  <div className="flex items-center gap-1.5 text-2xs font-bold text-slate-800">
                    <Layers className="w-3.5 h-3.5 text-amber-600" />
                    <span>Preferensi Aroma &amp; Produk</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {profile.favoriteProduct || '-'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.scentBreakdown.length > 0 ? (
                      profile.scentBreakdown.map((sc) => (
                        <span
                          key={sc.family}
                          className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-3xs font-semibold"
                        >
                          {sc.family} ({sc.qty})
                        </span>
                      ))
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-3xs font-semibold">
                        {profile.topScentFamily}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Itemized Order Timeline — Separated by WA Commerce, Shopee & TikTok Shop */}
              <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <ShoppingBag className="w-4 h-4 text-[#127a60]" />
                      <span>
                        Riwayat Transaksi ({ordersList.length} Invoice Rinci
                        {profile.historicalSummary
                          ? ` + ${profile.historicalSummary.orderCount} Arsip Historis`
                          : ''}
                        )
                      </span>
                    </div>
                    <span className="text-3xs text-slate-500 font-mono">
                      {profile.items.length} SKU tercatat
                    </span>
                  </div>

                  {/* Channel Tabs: Semua | WA Commerce | Shopee | TikTok Shop */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        {
                          id: 'all',
                          label: 'Semua Channel',
                          badge: ordersList.length > 0 ? String(ordersList.length) : profile.historicalSummary ? 'Arsip' : '0',
                          activeCls: 'bg-slate-900 text-white border-slate-900',
                        },
                        {
                          id: 'wacommerce',
                          label: 'WA Commerce',
                          badge: String(waOrdersCount),
                          activeCls: 'bg-[#127a60] text-white border-[#127a60]',
                        },
                        {
                          id: 'shopee',
                          label: 'Shopee',
                          badge: shopeeOrdersCount > 0 ? String(shopeeOrdersCount) : hasShopeeHist ? 'Arsip' : '0',
                          activeCls: 'bg-orange-600 text-white border-orange-600',
                        },
                        {
                          id: 'tiktok',
                          label: 'TikTok Shop',
                          badge: tiktokOrdersCount > 0 ? String(tiktokOrdersCount) : hasTiktokHist ? 'Arsip' : '0',
                          activeCls: 'bg-slate-800 text-white border-slate-800',
                        },
                      ] as const
                    ).map((tab) => {
                      const active = orderChannelTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setOrderChannelTab(tab.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-3xs font-bold border transition ${
                            active
                              ? tab.activeCls
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded-full font-mono ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {tab.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredOrders.length === 0 && !showHistoricalCard ? (
                  <div className="p-5 text-center space-y-1.5">
                    <Package className="w-6 h-6 text-slate-300 mx-auto" />
                    <div className="text-xs font-semibold text-slate-700">
                      {orderChannelTab === 'all'
                        ? 'Customer Marketplace Historis (2022–2025)'
                        : `Belum ada transaksi ${
                            orderChannelTab === 'wacommerce'
                              ? 'WA Commerce'
                              : orderChannelTab === 'shopee'
                                ? 'Shopee'
                                : 'TikTok Shop'
                          } yang ter-link ke No. WA ini`}
                    </div>
                    <p className="text-2xs text-slate-500 max-w-md mx-auto">
                      {orderChannelTab === 'all'
                        ? `Golden Record & RFM Score sudah aktif (${profile.totalOrder}x order · ${formatCurrencyIDR(profile.totalBelanjaRp)}).`
                        : 'Order marketplace yang belum ter-link ke No. WA dapat dilihat terpisah di tab "Shopee & TikTok (Belum Ter-Track)".'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredOrders.map((ord) => {
                      const ordItems = itemsByOrder.get(ord.OrderId) || [];
                      const chKind = classifyOrderChannel(ord.Channel);
                      const chBadgeCls =
                        chKind === 'shopee'
                          ? 'bg-orange-50 text-orange-700 border-orange-200'
                          : chKind === 'tiktok'
                            ? 'bg-slate-900 text-white border-slate-800'
                            : 'bg-emerald-50 text-[#127a60] border-emerald-200';
                      return (
                        <div key={ord.OrderId} className="p-3.5 space-y-2 hover:bg-slate-50/60">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-bold text-slate-900">
                                {formatDateWIB(ord.OrderDate)}
                              </span>
                              <span className={`px-2 py-0.5 rounded border text-3xs font-semibold ${chBadgeCls}`}>
                                {ord.Channel}
                              </span>
                              {ord.HandledBy && (
                                <span className="inline-flex items-center gap-1 text-3xs text-slate-500">
                                  <UserCheck className="w-3 h-3" />
                                  {ord.HandledBy.startsWith('Arsip') ? ord.HandledBy : `CS: ${ord.HandledBy}`}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-xs font-bold text-slate-900">
                              {ord.TotalAmountRp > 0 ? (
                                formatCurrencyIDR(ord.TotalAmountRp)
                              ) : (
                                <span className="font-sans text-3xs font-semibold text-slate-400">
                                  Nominal tdk tercatat
                                </span>
                              )}
                            </div>
                          </div>

                          {ordItems.length > 0 ? (
                            <div className="space-y-1 pl-2 border-l-2 border-emerald-200">
                              {ordItems.map((it) => (
                                <div
                                  key={it.ItemKey}
                                  className="flex items-center justify-between gap-2 text-2xs"
                                >
                                  <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-bold text-slate-700">
                                      {it.Qty}x
                                    </span>
                                    <span className="text-slate-800 font-medium truncate">
                                      {it.ProductName}
                                    </span>
                                    {it.SizeMl > 0 && (
                                      <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 text-3xs font-mono">
                                        {it.SizeMl}ml
                                      </span>
                                    )}
                                    <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 text-3xs">
                                      {it.ScentFamily}
                                    </span>
                                  </div>
                                  {it.SubtotalRp > 0 && (
                                    <span className="font-mono text-slate-600 shrink-0">
                                      {formatCurrencyIDR(it.SubtotalRp)}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-2xs text-slate-600">{ord.ItemsSummary || '-'}</div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 text-3xs text-slate-400">
                            <span className="font-mono truncate max-w-[260px]">
                              ID: {ord.OrderId}
                            </span>
                            {ord.PredictedRefillDate && (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                <CalendarClock className="w-3 h-3" />
                                Est. Refill: {formatDateWIB(ord.PredictedRefillDate)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Subtle note when Master DB records extra orders not in raw archive */}
                    {orderChannelTab === 'all' && !showHistoricalCard && profile.totalOrder > ordersList.length && (() => {
                      const diffOrders = profile.totalOrder - ordersList.length;
                      const sumLoadedRp = ordersList.reduce((s, o) => s + (Number(o.TotalAmountRp) || 0), 0);
                      const diffRp = Math.max(0, profile.totalBelanjaRp - sumLoadedRp);
                      return (
                        <div className="px-3.5 py-2.5 bg-slate-50/80 text-3xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            + <strong>{formatNumber(diffOrders)}x order historis tambahan</strong> tercatat di Master Database (file invoice mentah tidak tersedia di arsip Drive D).
                          </span>
                          {diffRp > 0 && (
                            <span className="font-mono font-semibold text-slate-700">
                              +{formatCurrencyIDR(diffRp)}
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    {/* Rekap Historis Marketplace (2022–2025) */}
                    {showHistoricalCard && profile.historicalSummary && (() => {
                      const hist = profile.historicalSummary;
                      const allBreakdown = hist.channelBreakdown || [];
                      const visibleBreakdown = allBreakdown.filter((b) => {
                        if (orderChannelTab === 'all') return true;
                        return classifyOrderChannel(b.channel) === orderChannelTab;
                      });
                      const isChannelFiltered = orderChannelTab !== 'all' && visibleBreakdown.length > 0;

                      const sumAllOrders = allBreakdown.reduce((s, b) => s + b.orderCount, 0);
                      const sumAllQty = allBreakdown.reduce((s, b) => s + b.qty, 0);
                      const sumAllRp = allBreakdown.reduce((s, b) => s + b.totalBelanjaRp, 0);
                      const zeroRpChannels = allBreakdown.filter((b) => b.totalBelanjaRp === 0 && b.orderCount > 0);

                      const headerOrders = isChannelFiltered
                        ? visibleBreakdown.reduce((s, b) => s + b.orderCount, 0)
                        : hist.orderCount;
                      const headerQty = isChannelFiltered
                        ? visibleBreakdown.reduce((s, b) => s + b.qty, 0)
                        : hist.qty;
                      const headerRp = isChannelFiltered
                        ? visibleBreakdown.reduce((s, b) => s + b.totalBelanjaRp, 0)
                        : hist.totalBelanjaRp;

                      const hasOrderDiff = allBreakdown.length > 0 && sumAllOrders !== hist.orderCount;
                      const hasRpDiff =
                        allBreakdown.length > 0 &&
                        sumAllRp > 0 &&
                        Math.abs(sumAllRp - hist.totalBelanjaRp) > 1000;

                      return (
                        <div className="p-3.5 bg-amber-50/40 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-3xs font-bold">
                                Arsip Historis ({hist.years.join(', ') || '2022–2025'})
                              </span>
                              {(isChannelFiltered
                                ? visibleBreakdown.map((b) => b.channel)
                                : hist.channels
                              ).map((ch) => (
                                <span
                                  key={ch}
                                  className="px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200 text-3xs font-semibold"
                                >
                                  {ch}
                                </span>
                              ))}
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-xs font-bold text-slate-900">
                                {headerRp > 0
                                  ? formatCurrencyIDR(headerRp)
                                  : 'Nominal tdk tercatat di raw'}
                              </div>
                              {!isChannelFiltered && allBreakdown.length > 0 && (
                                <div className="text-3xs text-slate-500">
                                  Rekap Master DB lama
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="pl-2.5 border-l-2 border-amber-300 space-y-2 text-2xs">
                            <div className="font-semibold text-slate-800">
                              {formatNumber(headerOrders)}x{' '}
                              {isChannelFiltered ? 'invoice unik' : 'pesanan tercatat (Master DB)'} ·{' '}
                              <span className="font-mono">{formatNumber(headerQty)} pcs</span>
                              {hist.favoriteProduct && (
                                <span className="text-slate-600 font-normal">
                                  {' '}
                                  · Produk dominan:{' '}
                                  <strong className="text-slate-900">
                                    {hist.favoriteProduct}
                                  </strong>
                                </span>
                              )}
                            </div>

                            {visibleBreakdown.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                                {visibleBreakdown.map((b) => {
                                  const kind = classifyOrderChannel(b.channel);
                                  const pillCls =
                                    kind === 'shopee'
                                      ? 'bg-orange-50 text-orange-700 border-orange-200'
                                      : kind === 'tiktok'
                                        ? 'bg-slate-900 text-white border-slate-800'
                                        : 'bg-slate-100 text-slate-700 border-slate-200';
                                  return (
                                    <div
                                      key={b.channel}
                                      className="rounded-lg bg-white/90 border border-amber-200/80 px-2.5 py-2 space-y-1"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className={`px-1.5 py-0.5 rounded border text-3xs font-bold ${pillCls}`}>
                                          {b.channel}
                                        </span>
                                        <span className="font-mono font-bold text-slate-900 text-2xs">
                                          {b.totalBelanjaRp > 0 ? (
                                            formatCurrencyIDR(b.totalBelanjaRp)
                                          ) : (
                                            <span className="text-slate-500 font-sans font-semibold text-3xs">
                                              Nominal tdk tercatat
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                      <div className="text-3xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        <span className="font-semibold text-slate-800">
                                          {formatNumber(b.orderCount)}x invoice unik · {formatNumber(b.qty)} pcs
                                        </span>
                                        {(b.firstOrderDate || b.lastOrderDate) && (
                                          <span>
                                            ({b.firstOrderDate ? formatDateWIB(b.firstOrderDate) : '...'}
                                            {b.lastOrderDate && b.lastOrderDate !== b.firstOrderDate
                                              ? ` – ${formatDateWIB(b.lastOrderDate)}`
                                              : ''}
                                            )
                                          </span>
                                        )}
                                      </div>
                                      {b.favoriteProduct && (
                                        <div className="text-3xs text-slate-500 truncate">
                                          Top: <span className="font-medium text-slate-700">{b.favoriteProduct}</span>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Penjelasan transparan perhitungan agar tidak ambigu */}
                            {!isChannelFiltered && allBreakdown.length > 0 && (hasOrderDiff || hasRpDiff || zeroRpChannels.length > 0) && (
                              <div className="rounded-lg bg-amber-100/60 border border-amber-200/80 px-2.5 py-2 text-3xs text-amber-950 leading-relaxed space-y-0.5">
                                <div className="font-bold">Catatan Perhitungan (Anti-Ambigu):</div>
                                <div>
                                  • <strong>Breakdown Channel (File Raw):</strong>{' '}
                                  <span className="font-mono font-semibold">{formatNumber(sumAllOrders)}x</span> invoice unik ({formatNumber(sumAllQty)} pcs) · Total tercatat{' '}
                                  <span className="font-mono font-semibold">{formatCurrencyIDR(sumAllRp)}</span>
                                  {zeroRpChannels.length > 0 && (
                                    <span>
                                      {' '}
                                      (+ {zeroRpChannels.map((z) => `${z.orderCount}x ${z.channel}`).join(', ')} yang tidak mencantumkan kolom harga di file Excel raw 2023/2025)
                                    </span>
                                  )}.
                                </div>
                                {(hasOrderDiff || hasRpDiff) && (
                                  <div>
                                    • <strong>Kenapa beda dengan Rekap Master DB ({formatNumber(hist.orderCount)}x · {formatCurrencyIDR(hist.totalBelanjaRp)})?</strong>{' '}
                                    {hist.orderCount > sumAllOrders
                                      ? 'Pada import Master DB lama, 1 invoice yang berisi beberapa SKU dihitung per baris Excel (sehingga order & nominal multi-SKU terhitung ganda), sedangkan breakdown di atas sudah dideduplikasi per No. Pesanan.'
                                      : 'Sebagian order historis memiliki nominal/baris tambahan di rekap Master DB yang tidak tercantum di file raw per-channel.'}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="text-3xs text-slate-500">
                              {hist.firstOrderDate && hist.firstOrderDate !== '-'
                                ? `Order pertama tercatat: ${formatDateWIB(hist.firstOrderDate)} · `
                                : ''}
                              Breakdown per channel dari arsip raw marketplace (2022–2025).
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
};
