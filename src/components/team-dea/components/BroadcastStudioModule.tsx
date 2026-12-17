'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  ShieldCheck,
  Sparkles,
  Download,
  RefreshCw,
  CheckCircle2,
  MessageCircle,
  Users,
  Copy,
  Check,
  AlertTriangle,
  Filter,
  Send,
  ListChecks,
  Square,
  AlertCircle,
  Upload,
  FileSpreadsheet,
  Image as ImageIcon,
  X,
  Clock,
  CalendarClock,
  Play,
  Trash2,
  Database,
  Cloud,
  History,
  Search,
  ChevronLeft,
  ChevronRight,
  Plus,
  Pencil,
  Save,
  Eye,
  Loader2,
  ChevronDown,
} from 'lucide-react';
import {
  MarketplaceCustomerRecord,
  TahunFilter,
  TierFilter,
  BuyerTypeFilter,
  FrequencyFilter,
  BroadcastStatusFilter,
  SortOption,
  INDONESIA_PROVINCES,
  POPULAR_VARIANTS,
  MARKETPLACE_OPTIONS,
  FREQUENCY_OPTIONS,
  queryMarketplaceCustomers,
  getSpendTierBadge,
} from '../services/marketplaceService';
import { LiveChatIntent } from '../types';
import { formatCurrencyIDR, formatNumber } from '../utils/formatters';

interface BroadcastStudioModuleProps {
  onOpenInLiveChat?: (intent: LiveChatIntent) => void;
}

interface BroadcastTemplate {
  id: string;
  name: string;
  tag: string;
  body: string;
}

interface BroadcastMedia {
  filename: string;
  mimetype: string;
  sizeBytes: number;
  dataBase64: string;
  previewUrl: string;
}

interface BroadcastScheduleRow {
  Id: number;
  CampaignName: string;
  ScheduledAt: string;
  Status: 'SCHEDULED' | 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED' | string;
  DelayMinSec: number;
  DelayMaxSec: number;
  BatchSize?: number;
  BatchCooldownSec?: number;
  TotalTargets: number;
  SentCount: number;
  FailedCount: number;
  HasMedia?: boolean;
  MediaFilename?: string;
  TemplateText?: string;
  LastError?: string;
}

interface BroadcastSentLogRow {
  id: number;
  phone: string;
  nama: string;
  marketplace: string;
  campaignName: string;
  preview: string;
  channel: string;
  status: 'DELIVERED' | 'SENT' | 'FAILED' | 'ONGOING' | string;
  occurredAt: string;
}

const TEMPLATES_STORAGE_KEY = 'scentplus_broadcast_templates_v1';

type AudienceSource = 'master-db' | 'import-file';

const MAX_DELAY_SEC = 600;
const MAX_BROADCAST_IMAGE_BYTES = 2.8 * 1024 * 1024;

function clampInt(raw: string, fallback: number, min: number, max: number): number {
  const n = parseInt(String(raw).replace(/[^0-9]/g, ''), 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function formatSecHuman(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0 ? `${s} dtk (${m} mnt)` : `${s} dtk (${m}m ${rem}d)`;
}

function formatCountdownMMSS(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const PRESET_TEMPLATES: BroadcastTemplate[] = [
  {
    id: 'repeat-varian',
    name: 'Repeat Order Varian Favorit',
    tag: 'Aktif 2025 / Loyal',
    body: 'Halo Kak {nama} 👋\n\nTerima kasih sudah jadi bagian dari Scentplus! Kami lihat Kakak suka varian *{varian}* nih. Khusus minggu ini ada *Promo Repeat Order + Bonus Voucher* untuk pelanggan setia {marketplace}.\n\nMau aku kirimkan katalog promo spesialnya hari ini, Kak?',
  },
  {
    id: 'vip-top-spender',
    name: 'VIP Top & High Spender Exclusive',
    tag: 'Belanja ≥ Rp 3 Jt',
    body: 'Halo Kak {nama} ✨\n\nSebagai salah satu *VIP Top Spender Scentplus*, Kakak berhak dapat akses *Prioritas Bundling Eksklusif + Potongan Khusus Member* sebelum rilis umum.\n\nVarian favorit Kakak (*{varian}*) juga sedang ready stok terbatas. Boleh aku share detail VIP Offer-nya ya Kak?',
  },
  {
    id: 'winback-2024',
    name: 'Win-Back Customer 2024',
    tag: 'Reaktivasi 2024',
    body: 'Halo Kak {nama}, apa kabar? 😊\n\nSudah cukup lama nih sejak order terakhir Kakak di Scentplus (*{varian}*). Kami baru saja merilis koleksi baru yang wanginya makin tahan lama!\n\nKhusus untuk Kakak, ada *Voucher Kembali Belanja* khusus hari ini. Boleh aku spill promonya Kak?',
  },
  {
    id: 'regional-promo',
    name: 'Promo Gratis Ongkir Regional',
    tag: 'Filter Provinsi',
    body: 'Halo Kak {nama} 👋\n\nKabar baik buat pengiriman ke area *{provinsi}*! Minggu ini ada promo *Subsidi Ongkir + Paket Bundling Hemat* untuk varian favorit Kakak (*{varian}*).\n\nKalau mau cek pilihan paketnya, balas *MAU* ya Kak!',
  },
];

function renderTemplate(template: string, rec?: MarketplaceCustomerRecord): string {
  const firstName = rec?.nama ? rec.nama.split(' ')[0] : 'Andi';
  const varian = rec?.produkFavorit || 'HRNY-SID-EFF-35ML';
  const marketplace = rec?.sumberMarketplace || 'Shopee';
  const provinsi = rec?.provinsi || 'JAWA BARAT';

  return template
    .replace(/\{nama\}/gi, firstName)
    .replace(/\{varian\}/gi, varian)
    .replace(/\{marketplace\}/gi, marketplace)
    .replace(/\{provinsi\}/gi, provinsi);
}

function normalizeIndoPhone(raw: unknown): string {
  let str = String(raw ?? '').trim();
  // Handle Excel scientific notation if any (e.g. 6.28123E+12)
  if (/^\d+(\.\d+)?e\+\d+$/i.test(str)) {
    const num = Number(str);
    if (!isNaN(num)) str = Math.round(num).toString();
  }
  const digits = str.replace(/[^0-9]/g, '');
  if (digits.length < 8) return '';
  if (digits.startsWith('08')) return `628${digits.slice(2)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function getDefaultScheduleDateTime(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatDateTimeWIB(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',').pop() || '' : res);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.readAsDataURL(file);
  });
}

export const BroadcastStudioModule: React.FC<BroadcastStudioModuleProps> = ({
  onOpenInLiveChat,
}) => {
  // Audience source: Master DB vs Imported File
  const [audienceSource, setAudienceSource] = useState<AudienceSource>('master-db');

  // Target Audience Matrix state (Master DB)
  const [tahun, setTahun] = useState<TahunFilter>('loyal');
  const [tier, setTier] = useState<TierFilter>('all');
  const [buyerType, setBuyerType] = useState<BuyerTypeFilter>('all');
  const [frequency, setFrequency] = useState<FrequencyFilter>('all');
  const [freqMinInput, setFreqMinInput] = useState<string>('');
  const [freqMaxInput, setFreqMaxInput] = useState<string>('');
  const [debouncedFreqMin, setDebouncedFreqMin] = useState<number | undefined>(undefined);
  const [debouncedFreqMax, setDebouncedFreqMax] = useState<number | undefined>(undefined);
  const [excludeBlasted, setExcludeBlasted] = useState<BroadcastStatusFilter>('30d');
  const [marketplace, setMarketplace] = useState<string>('all');
  const [provinsi, setProvinsi] = useState<string>('all');
  const [varian, setVarian] = useState<string>('all');
  const [sort, setSort] = useState<SortOption>('-Total Belanja Rp');
  const [batchLimit, setBatchLimit] = useState<number>(50);
  const [batchPage, setBatchPage] = useState<number>(0);

  // Cloud instant send & Sent History Audit Log state
  const [isSendingCloud, setIsSendingCloud] = useState<boolean>(false);
  const [sentLogs, setSentLogs] = useState<BroadcastSentLogRow[]>([]);
  const [sentLogsTotal, setSentLogsTotal] = useState<number>(0);
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(false);
  const [logSearchInput, setLogSearchInput] = useState<string>('');
  const [debouncedLogSearch, setDebouncedLogSearch] = useState<string>('');

  // Imported file targets
  const [importedTargets, setImportedTargets] = useState<MarketplaceCustomerRecord[]>([]);
  const [importedFileName, setImportedFileName] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Live target queue (Master DB)
  const [dbTargets, setDbTargets] = useState<MarketplaceCustomerRecord[]>([]);
  const [totalMatched, setTotalMatched] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Template Studio + Media Image state (CRUD persisted in localStorage)
  const [templates, setTemplates] = useState<BroadcastTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // fallback to defaults
    }
    return PRESET_TEMPLATES;
  });
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0].id;
      }
    } catch {
      // ignore
    }
    return PRESET_TEMPLATES[0].id;
  });
  const [messageTemplate, setMessageTemplate] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0].body;
      }
    } catch {
      // ignore
    }
    return PRESET_TEMPLATES[0].body;
  });
  const [templateFormMode, setTemplateFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateNameInput, setTemplateNameInput] = useState<string>('');
  const [templateTagInput, setTemplateTagInput] = useState<string>('');
  const [templateBodyInput, setTemplateBodyInput] = useState<string>('');
  const [templateFeedback, setTemplateFeedback] = useState<string | null>(null);

  // Searchable Variant Combobox state
  const [varianSearchInput, setVarianSearchInput] = useState<string>('');
  const [isVarianDropdownOpen, setIsVarianDropdownOpen] = useState<boolean>(false);
  const varianDropdownRef = useRef<HTMLDivElement | null>(null);

  // Broadcast History filter & copywriting preview modal
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'DELIVERED' | 'ONGOING' | 'FAILED'>('all');
  const [previewLogModal, setPreviewLogModal] = useState<BroadcastSentLogRow | null>(null);

  const [copiedTemplate, setCopiedTemplate] = useState<boolean>(false);
  const [broadcastMedia, setBroadcastMedia] = useState<BroadcastMedia | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  // Delay interval & Jeda batch settings (langsung bisa ketik manual, maks 600 detik)
  const [delayMinInput, setDelayMinInput] = useState<string>('5');
  const [delayMaxInput, setDelayMaxInput] = useState<string>('12');
  const [batchEnabled, setBatchEnabled] = useState<boolean>(true);
  const [batchSizeInput, setBatchSizeInput] = useState<string>('20');
  const [batchCooldownInput, setBatchCooldownInput] = useState<string>('120');

  // Batch Live-Send state
  const [sentIds, setSentIds] = useState<Set<number>>(new Set());
  const [isSendingBatch, setIsSendingBatch] = useState<boolean>(false);
  const [batchStatusMsg, setBatchStatusMsg] = useState<{
    tone: 'emerald' | 'amber' | 'rose';
    text: string;
  } | null>(null);
  const stopBatchRef = useRef<boolean>(false);
  const batchAbortRef = useRef<AbortController | null>(null);
  const delayIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const delayResolveRef = useRef<(() => void) | null>(null);

  // Schedule Broadcast state
  const [showScheduleForm, setShowScheduleForm] = useState<boolean>(false);
  const [scheduleCampaignName, setScheduleCampaignName] = useState<string>('');
  const [scheduleDateTime, setScheduleDateTime] = useState<string>(getDefaultScheduleDateTime);
  const [isSavingSchedule, setIsSavingSchedule] = useState<boolean>(false);
  const [schedules, setSchedules] = useState<BroadcastScheduleRow[]>([]);
  const [isLoadingSchedules, setIsLoadingSchedules] = useState<boolean>(false);
  const [runningScheduleId, setRunningScheduleId] = useState<number | null>(null);
  const [stoppingScheduleId, setStoppingScheduleId] = useState<number | null>(null);

  // Active target list depends on selected source
  const targets = audienceSource === 'import-file' ? importedTargets : dbTargets;

  useEffect(() => {
    return () => {
      if (broadcastMedia?.previewUrl) {
        URL.revokeObjectURL(broadcastMedia.previewUrl);
      }
    };
  }, [broadcastMedia]);

  const getDelayRange = (): { minSec: number; maxSec: number; label: string } => {
    const rawMin = clampInt(delayMinInput, 5, 1, MAX_DELAY_SEC);
    const rawMax = clampInt(delayMaxInput, rawMin, 1, MAX_DELAY_SEC);
    const minSec = Math.min(rawMin, rawMax);
    const maxSec = Math.max(rawMin, rawMax);
    return {
      minSec,
      maxSec,
      label: minSec === maxSec ? `Tetap ${formatSecHuman(minSec)}` : `Acak ${minSec}–${maxSec} dtk`,
    };
  };

  const getBatchConfig = (): { batchSize: number; cooldownSec: number; label: string } => {
    if (!batchEnabled) {
      return { batchSize: 0, cooldownSec: 0, label: 'Nonaktif' };
    }
    const batchSize = clampInt(batchSizeInput, 20, 1, 500);
    const cooldownSec = clampInt(batchCooldownInput, 120, 1, MAX_DELAY_SEC);
    return {
      batchSize,
      cooldownSec,
      label: `${batchSize} pesan · ${formatSecHuman(cooldownSec)}`,
    };
  };

  const getEstimatedDurationLabel = (): string => {
    const count = targets.length;
    if (count <= 1) return '± < 1 menit';
    const { minSec, maxSec } = getDelayRange();
    const { batchSize, cooldownSec } = getBatchConfig();
    const avgMsgDelay = (minSec + maxSec) / 2;
    const batchBreaks = batchSize > 0 ? Math.floor((count - 1) / batchSize) : 0;
    const normalDelays = Math.max(0, count - 1 - batchBreaks);
    const totalSec = count * 1.2 + normalDelays * avgMsgDelay + batchBreaks * cooldownSec;
    if (totalSec < 60) return `± ${Math.ceil(totalSec)} detik`;
    const mins = Math.ceil(totalSec / 60);
    if (mins < 60) return `± ${mins} menit`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `± ${hrs} jam ${remMins} mnt` : `± ${hrs} jam`;
  };

  useEffect(() => {
    const t = setTimeout(() => {
      const pMin = parseInt(freqMinInput.replace(/[^0-9]/g, ''), 10);
      const pMax = parseInt(freqMaxInput.replace(/[^0-9]/g, ''), 10);
      setDebouncedFreqMin(!isNaN(pMin) ? pMin : undefined);
      setDebouncedFreqMax(!isNaN(pMax) ? pMax : undefined);
    }, 350);
    return () => clearTimeout(t);
  }, [freqMinInput, freqMaxInput]);

  const loadTargets = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await queryMarketplaceCustomers({
        page: batchPage,
        pageSize: batchLimit,
        sort,
        tahun,
        tier,
        buyerType,
        frequency,
        minOrders: frequency === 'custom' ? debouncedFreqMin : undefined,
        maxOrders: frequency === 'custom' ? debouncedFreqMax : undefined,
        excludeBlasted,
        marketplace,
        provinsi,
        varian,
        q: '',
      });
      setDbTargets(res.records);
      setTotalMatched(res.totalRows);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat target broadcast');
    } finally {
      setIsLoading(false);
    }
  }, [
    batchPage,
    batchLimit,
    sort,
    tahun,
    tier,
    buyerType,
    frequency,
    debouncedFreqMin,
    debouncedFreqMax,
    excludeBlasted,
    marketplace,
    provinsi,
    varian,
  ]);

  const filterResetKey = `${batchLimit}|${sort}|${tahun}|${tier}|${buyerType}|${frequency}|${debouncedFreqMin}|${debouncedFreqMax}|${excludeBlasted}|${marketplace}|${provinsi}|${varian}`;
  const [prevFilterResetKey, setPrevFilterResetKey] = useState(filterResetKey);
  if (prevFilterResetKey !== filterResetKey) {
    setPrevFilterResetKey(filterResetKey);
    setBatchPage(0);
  }

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadTargets();
    });
    return () => {
      active = false;
    };
  }, [loadTargets]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedLogSearch(logSearchInput.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [logSearchInput]);

  const loadSentLogs = useCallback(async (silent = false) => {
    if (!silent) setIsLoadingLogs(true);
    try {
      const qs = new URLSearchParams();
      qs.set('logs', '1');
      qs.set('limit', '100');
      if (debouncedLogSearch) qs.set('q', debouncedLogSearch);
      const res = await fetch(`/api/broadcast/schedules?${qs.toString()}`);
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.logs)) {
        setSentLogs(json.logs);
        setSentLogsTotal(Number(json.totalRows || json.logs.length));
      }
    } catch {
      // Non-fatal
    } finally {
      if (!silent) setIsLoadingLogs(false);
    }
  }, [debouncedLogSearch]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSentLogs(false);
    });
    return () => {
      active = false;
    };
  }, [loadSentLogs]);

  const loadSchedules = useCallback(async (silent = false) => {
    if (!silent) setIsLoadingSchedules(true);
    try {
      const res = await fetch('/api/broadcast/schedules');
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.list)) {
        setSchedules(json.list);
      }
    } catch {
      // Non-fatal
    } finally {
      if (!silent) setIsLoadingSchedules(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSchedules(false);
    });
    return () => {
      active = false;
    };
  }, [loadSchedules]);

  // Auto-trigger due schedules every 5s while Broadcast Center is open (paced 1 message per tick)
  const isCheckingDueRef = useRef<boolean>(false);
  useEffect(() => {
    const checkDue = async () => {
      if (isCheckingDueRef.current) return;
      const hasDue = schedules.some(
        (s) => s.Status === 'SCHEDULED' && new Date(s.ScheduledAt).getTime() <= Date.now()
      );
      if (!hasDue) return;
      isCheckingDueRef.current = true;
      try {
        const res = await fetch('/api/broadcast/schedules?runDue=1');
        const json = await res.json();
        if (json.executed > 0 || json.status === 'FAILED') {
          loadSchedules(true);
          loadSentLogs(true);
          loadTargets();
        }
      } catch {
        // ignore
      } finally {
        isCheckingDueRef.current = false;
      }
    };
    const interval = setInterval(checkDue, 5000);
    return () => clearInterval(interval);
  }, [schedules, loadSchedules, loadSentLogs, loadTargets]);

  // --- #6 Import Excel / CSV Handler ---
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        setImportError('File tidak memiliki sheet data.');
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
        defval: '',
      });

      if (rows.length === 0) {
        setImportError('File kosong — pastikan baris pertama berisi header (Nama, WhatsApp).');
        return;
      }

      const seenPhones = new Set<string>();
      const parsed: MarketplaceCustomerRecord[] = [];

      rows.forEach((row, idx) => {
        const entries = Object.entries(row);
        const findCol = (patterns: RegExp[]) => {
          for (const p of patterns) {
            const found = entries.find(([k]) => p.test(k.toLowerCase().trim()));
            if (found && String(found[1] ?? '').trim() !== '') return String(found[1]).trim();
          }
          return '';
        };

        const rawPhone = findCol([
          /whatsapp/,
          /no\.?\s*wa/,
          /^wa$/,
          /kontak/,
          /telepon/,
          /telp/,
          /phone/,
          /hp/,
          /nomor/,
        ]);
        const phone = normalizeIndoPhone(rawPhone);
        if (!phone || seenPhones.has(phone)) return;
        seenPhones.add(phone);

        const nama =
          findCol([/nama\s*cust/, /^nama$/, /name/, /pelanggan/, /customer/]) ||
          `Customer ${parsed.length + 1}`;
        const varianVal = findCol([/varian/, /produk/, /product/, /item/]) || 'Scentplus';
        const mpVal = findCol([/marketplace/, /sumber/, /channel/, /source/]) || 'Import Excel';
        const provVal = findCol([/provinsi/, /kota/, /city/, /daerah/]) || '-';

        parsed.push({
          id: 900000 + idx,
          nama,
          kontak: phone,
          provinsi: provVal,
          totalOrder: 1,
          totalQty: 1,
          totalBelanjaRp: 0,
          produkFavorit: varianVal,
          sumberMarketplace: mpVal,
          tahunAktif: 'Import',
          orderPertama: '-',
          terakhirBelanja: '-',
        });
      });

      if (parsed.length === 0) {
        setImportError(
          'Tidak ditemukan nomor WhatsApp valid. Pastikan ada kolom "WhatsApp" / "No WA" / "Kontak" dengan nomor HP.'
        );
        return;
      }

      setImportedTargets(parsed);
      setImportedFileName(file.name);
      setAudienceSource('import-file');
      setSentIds(new Set());
      setBatchStatusMsg({
        tone: 'emerald',
        text: `Berhasil import ${formatNumber(parsed.length)} kontak WhatsApp unik dari "${file.name}"!`,
      });
    } catch (err: unknown) {
      setImportError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV. Pastikan format valid.'
      );
    }
  };

  const handleDownloadImportTemplate = () => {
    const sample = [
      {
        Nama: 'Budi Santoso',
        WhatsApp: '081234567890',
        Varian: 'HRNY-SID-EFF-35ML',
        Marketplace: 'WhatsApp',
        Provinsi: 'JAWA BARAT',
      },
      {
        Nama: 'Siti Aminah',
        WhatsApp: '6285678901234',
        Varian: 'DOM-50-HRNY-35ML',
        Marketplace: 'Shopee',
        Provinsi: 'DKI JAKARTA',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TargetBroadcast');
    XLSX.writeFile(wb, 'template_import_broadcast_scentplus.xlsx');
  };

  // --- #7 Broadcast Image Media Handler ---
  const handleSelectBroadcastMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setBatchStatusMsg({
        tone: 'rose',
        text: 'Format media broadcast harus berupa gambar (JPG, PNG, atau WEBP).',
      });
      return;
    }

    if (file.size > MAX_BROADCAST_IMAGE_BYTES) {
      setBatchStatusMsg({
        tone: 'rose',
        text: `Ukuran gambar ${(file.size / (1024 * 1024)).toFixed(2)} MB terlalu besar. Maksimal 2,8 MB.`,
      });
      return;
    }

    try {
      const dataBase64 = await fileToBase64(file);
      const previewUrl = URL.createObjectURL(file);
      setBroadcastMedia({
        filename: file.name,
        mimetype: file.type || 'image/jpeg',
        sizeBytes: file.size,
        dataBase64,
        previewUrl,
      });
    } catch (err: unknown) {
      setBatchStatusMsg({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal memuat file gambar',
      });
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
    } catch {
      // ignore quota error
    }
  }, [templates]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (varianDropdownRef.current && !varianDropdownRef.current.contains(e.target as Node)) {
        setIsVarianDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelectPreset = (tpl: BroadcastTemplate) => {
    setSelectedTemplateId(tpl.id);
    setMessageTemplate(tpl.body);
    setTemplateFormMode('closed');
  };

  const handleOpenCreateTemplate = () => {
    setTemplateFormMode('create');
    setEditingTemplateId(null);
    setTemplateNameInput('');
    setTemplateTagInput('Promo Baru');
    setTemplateBodyInput(messageTemplate || '');
  };

  const handleOpenEditTemplate = (tpl: BroadcastTemplate) => {
    setTemplateFormMode('edit');
    setEditingTemplateId(tpl.id);
    setTemplateNameInput(tpl.name);
    setTemplateTagInput(tpl.tag || '');
    setTemplateBodyInput(tpl.body);
  };

  const handleSaveTemplateForm = () => {
    const cleanName = templateNameInput.trim();
    const cleanBody = templateBodyInput.trim();
    if (!cleanName || !cleanBody) return;

    if (templateFormMode === 'edit' && editingTemplateId) {
      setTemplates((prev) =>
        prev.map((t) =>
          t.id === editingTemplateId
            ? { ...t, name: cleanName, tag: templateTagInput.trim() || 'Custom', body: cleanBody }
            : t
        )
      );
      if (selectedTemplateId === editingTemplateId) {
        setMessageTemplate(cleanBody);
      }
      setTemplateFeedback(`Template "${cleanName}" berhasil diperbarui!`);
    } else {
      const newTpl: BroadcastTemplate = {
        id: `custom-${Date.now()}`,
        name: cleanName,
        tag: templateTagInput.trim() || 'Custom',
        body: cleanBody,
      };
      setTemplates((prev) => [newTpl, ...prev]);
      setSelectedTemplateId(newTpl.id);
      setMessageTemplate(newTpl.body);
      setTemplateFeedback(`Template baru "${cleanName}" berhasil disimpan!`);
    }
    setTemplateFormMode('closed');
    setEditingTemplateId(null);
    setTimeout(() => setTemplateFeedback(null), 3000);
  };

  const handleQuickSaveActiveTemplate = () => {
    const activeTpl = templates.find((t) => t.id === selectedTemplateId);
    if (!activeTpl) return;
    setTemplates((prev) =>
      prev.map((t) => (t.id === activeTpl.id ? { ...t, body: messageTemplate } : t))
    );
    setTemplateFeedback(`Perubahan pada "${activeTpl.name}" tersimpan!`);
    setTimeout(() => setTemplateFeedback(null), 2500);
  };

  const handleDeleteTemplate = (tpl: BroadcastTemplate) => {
    if (templates.length <= 1) {
      setTemplateFeedback('Minimal harus tersisa 1 template.');
      setTimeout(() => setTemplateFeedback(null), 2500);
      return;
    }
    if (!window.confirm(`Hapus template "${tpl.name}"?`)) return;
    const remaining = templates.filter((t) => t.id !== tpl.id);
    setTemplates(remaining);
    if (selectedTemplateId === tpl.id && remaining[0]) {
      setSelectedTemplateId(remaining[0].id);
      setMessageTemplate(remaining[0].body);
    }
    if (editingTemplateId === tpl.id) {
      setTemplateFormMode('closed');
      setEditingTemplateId(null);
    }
    setTemplateFeedback(`Template "${tpl.name}" telah dihapus.`);
    setTimeout(() => setTemplateFeedback(null), 2500);
  };

  // Open single contact directly in Live Chats & Inbox
  const handleOpenSingleInLiveChat = (rec: MarketplaceCustomerRecord, idx: number) => {
    const queue = targets.map((t) => ({
      waId: t.kontak,
      name: t.nama,
      draftMessage: renderTemplate(messageTemplate, t),
    }));
    onOpenInLiveChat?.({
      waId: rec.kontak,
      name: rec.nama,
      draftMessage: renderTemplate(messageTemplate, rec),
      queue,
      queueIndex: idx,
    });
  };

  const handleOpenBatchQueueInLiveChat = () => {
    if (targets.length === 0) return;
    handleOpenSingleInLiveChat(targets[0], 0);
  };

  // --- Instant Stop Handler for Direct Batch Broadcast ---
  const handleStopBatch = () => {
    stopBatchRef.current = true;
    if (batchAbortRef.current) {
      batchAbortRef.current.abort();
      batchAbortRef.current = null;
    }
    if (delayIntervalRef.current) {
      clearInterval(delayIntervalRef.current);
      delayIntervalRef.current = null;
    }
    if (delayResolveRef.current) {
      delayResolveRef.current();
      delayResolveRef.current = null;
    }
  };

  // --- Cancellable 1-Second Live Countdown Sleep ---
  const waitWithCountdown = (totalSec: number, onTick: (remainingSec: number) => void): Promise<void> => {
    return new Promise<void>((resolve) => {
      let remaining = Math.max(1, Math.round(totalSec));
      onTick(remaining);
      delayResolveRef.current = resolve;
      delayIntervalRef.current = setInterval(() => {
        remaining -= 1;
        if (stopBatchRef.current || remaining <= 0) {
          if (delayIntervalRef.current) {
            clearInterval(delayIntervalRef.current);
            delayIntervalRef.current = null;
          }
          delayResolveRef.current = null;
          resolve();
          return;
        }
        onTick(remaining);
      }, 1000);
    });
  };

  // --- #7 + #8 Direct Sequential Batch Send (Supports Image + Delay Interval + Jeda Batch up to 600s) ---
  const handleSendBatchDirectly = async () => {
    if (targets.length === 0 || isSendingBatch) return;
    const { minSec, maxSec, label } = getDelayRange();
    const { batchSize, cooldownSec, label: batchLabel } = getBatchConfig();
    const totalBatches = batchSize > 0 ? Math.ceil(targets.length / batchSize) : 1;

    setIsSendingBatch(true);
    stopBatchRef.current = false;
    setBatchStatusMsg({
      tone: 'emerald',
      text: `Memulai broadcast ${broadcastMedia ? 'gambar + teks' : 'teks'} via WA Business Tri (interval: ${label}${batchSize > 0 ? ` · batch: ${batchLabel}` : ''})...`,
    });

    let successCount = 0;
    for (let i = 0; i < targets.length; i++) {
      if (stopBatchRef.current) {
        setBatchStatusMsg({
          tone: 'amber',
          text: `Broadcast dihentikan seketika! Terkirim: ${successCount} dari ${targets.length} kontak. Sisa antrean dibatalkan.`,
        });
        break;
      }

      const rec = targets[i];
      if (sentIds.has(rec.id)) continue;

      const rendered = renderTemplate(messageTemplate, rec);
      const reqBody = broadcastMedia
        ? {
            type: 'image',
            waId: rec.kontak,
            caption: rendered,
            file: {
              mimetype: broadcastMedia.mimetype,
              filename: broadcastMedia.filename,
              data: broadcastMedia.dataBase64,
            },
          }
        : {
            type: 'text',
            waId: rec.kontak,
            text: rendered,
          };

      try {
        const controller = new AbortController();
        batchAbortRef.current = controller;
        const res = await fetch('/api/waha/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-pi-broadcast': '1' },
          body: JSON.stringify(reqBody),
          signal: controller.signal,
        });
        batchAbortRef.current = null;
        const data = await res.json();

        if (!res.ok || !data.ok) {
          const errStr = data?.error || `HTTP ${res.status}`;
          fetch('/api/broadcast/schedules?action=log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerId: rec.id > 0 && audienceSource === 'master-db' ? rec.id : undefined,
              nama: rec.nama,
              kontak: rec.kontak,
              marketplace: rec.sumberMarketplace || 'Master DB',
              campaignName:
                scheduleCampaignName.trim() ||
                templates.find((t) => t.id === selectedTemplateId)?.name ||
                'Broadcast Langsung',
              preview: rendered,
              mode: 'browser',
              status: 'FAILED',
              error: errStr,
            }),
          }).catch(() => {});
          setBatchStatusMsg({
            tone: 'rose',
            text: `Gagal mengirim ke ${rec.nama}: ${errStr}. Pastikan WA Business Tri sudah di-scan QR di tab Live Chats.`,
          });
          break;
        }

        successCount++;
        setSentIds((prev) => {
          const next = new Set(prev);
          next.add(rec.id);
          return next;
        });

        // Permanently record sent audit log + stamp Terakhir Broadcast on master NocoDB
        fetch('/api/broadcast/schedules?action=log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerId: rec.id > 0 && audienceSource === 'master-db' ? rec.id : undefined,
            nama: rec.nama,
            kontak: rec.kontak,
            marketplace: rec.sumberMarketplace || 'Master DB',
            campaignName:
              scheduleCampaignName.trim() ||
              templates.find((t) => t.id === selectedTemplateId)?.name ||
              'Broadcast Langsung',
            preview: rendered,
            mode: 'browser',
            status: 'SENT',
          }),
        }).catch(() => {});

        const hasRemaining = targets.slice(i + 1).some((t) => !sentIds.has(t.id));
        if (hasRemaining && !stopBatchRef.current) {
          const isBatchBreak = batchSize > 0 && successCount % batchSize === 0;
          if (isBatchBreak) {
            const completedBatch = Math.floor(successCount / batchSize);
            await waitWithCountdown(cooldownSec, (rem) => {
              setBatchStatusMsg({
                tone: 'amber',
                text: `Batch ${completedBatch}/${totalBatches} selesai (${successCount}/${targets.length} terkirim). Istirahat jeda batch anti-banned: lanjut dalam ${formatCountdownMMSS(rem)} (${rem} dtk)...`,
              });
            });
          } else {
            const waitSec =
              minSec === maxSec
                ? minSec
                : Math.floor(minSec + Math.random() * (maxSec - minSec + 1));
            await waitWithCountdown(waitSec, (rem) => {
              setBatchStatusMsg({
                tone: 'emerald',
                text: `Terkirim ${successCount}/${targets.length} (barusan: ${rec.nama}). Jeda antar pesan: lanjut dalam ${rem >= 60 ? `${formatCountdownMMSS(rem)} (${rem} dtk)` : `${rem} detik`}...`,
              });
            });
          }

          if (stopBatchRef.current) {
            setBatchStatusMsg({
              tone: 'amber',
              text: `Broadcast dihentikan seketika! Terkirim: ${successCount} dari ${targets.length} kontak. Sisa antrean dibatalkan.`,
            });
            break;
          }
        } else {
          setBatchStatusMsg({
            tone: 'emerald',
            text: `Selesai! ${successCount}/${targets.length} pesan berhasil dikirim via WA Business Tri.`,
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setBatchStatusMsg({
            tone: 'amber',
            text: `Broadcast dihentikan seketika! Terkirim: ${successCount} dari ${targets.length} kontak. Sisa antrean dibatalkan.`,
          });
          break;
        }
        setBatchStatusMsg({
          tone: 'rose',
          text: err instanceof Error ? err.message : 'Koneksi ke server WA Tri terputus.',
        });
        break;
      }
    }

    batchAbortRef.current = null;
    if (delayIntervalRef.current) {
      clearInterval(delayIntervalRef.current);
      delayIntervalRef.current = null;
    }
    setIsSendingBatch(false);
    if (successCount > 0) {
      loadSentLogs(true);
    }
  };

  // --- Cloud Background Broadcast (Anti-Mati: runs on Dokploy server even if laptop/WiFi turns off) ---
  const handleSendViaCloudNow = async () => {
    if (targets.length === 0 || isSendingCloud || isSendingBatch) return;
    const { minSec, maxSec, label } = getDelayRange();
    const { batchSize, cooldownSec, label: batchLabel } = getBatchConfig();
    setIsSendingCloud(true);
    setBatchStatusMsg(null);
    try {
      const nowIso = new Date().toISOString();
      const autoName =
        scheduleCampaignName.trim() ||
        `Cloud Blast ${targets.length} Kontak (${
          audienceSource === 'import-file' ? importedFileName || 'Import' : `Batch ${batchPage + 1}`
        })`;

      const res = await fetch('/api/broadcast/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignName: autoName,
          scheduledAt: nowIso,
          delayMinSec: minSec,
          delayMaxSec: maxSec,
          batchSize,
          batchCooldownSec: cooldownSec,
          templateText: messageTemplate,
          media: broadcastMedia
            ? {
                filename: broadcastMedia.filename,
                mimetype: broadcastMedia.mimetype,
                data: broadcastMedia.dataBase64,
              }
            : null,
          targets,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBatchStatusMsg({
          tone: 'rose',
          text: json.error || `Gagal memulai Cloud Broadcast (HTTP ${res.status})`,
        });
        return;
      }

      const createdId = Number(json.schedule?.Id || 0);
      setScheduleCampaignName('');

      // Kick off the first message immediately and verify WAHA session status
      if (createdId > 0) {
        const runRes = await fetch(`/api/broadcast/schedules?runId=${createdId}`);
        const runJson = await runRes.json().catch(() => null);
        if (runJson && runJson.ok === false && runJson.error) {
          setBatchStatusMsg({
            tone: 'rose',
            text: runJson.error,
          });
        } else {
          const nextNote = runJson?.nextDelaySec
            ? ` Pesan berikutnya otomatis dijeda ${runJson.nextDelaySec} dtk.`
            : '';
          setBatchStatusMsg({
            tone: 'emerald',
            text: `Cloud Broadcast #${createdId} aktif (${targets.length} kontak · jeda: ${label}${batchSize > 0 ? ` · batch: ${batchLabel}` : ''}).${nextNote} Laptop & WiFi boleh dimatikan, proses tetap lanjut otomatis sesuai jeda.`,
          });
        }
        loadSchedules(true);
        loadSentLogs(true);
        loadTargets();
      } else {
        loadSchedules(false);
      }
    } catch (err: unknown) {
      setBatchStatusMsg({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal mengirim antrean ke Cloud Server',
      });
    } finally {
      setIsSendingCloud(false);
    }
  };

  // Merge live ongoing browser batch items with NocoDB permanent & Cloud ongoing logs
  const liveBrowserOngoingLogs: BroadcastSentLogRow[] = isSendingBatch
    ? targets
        .filter((t) => !sentIds.has(t.id))
        .map((t, idx) => ({
          id: -900000 - idx,
          phone: t.kontak,
          nama: t.nama,
          marketplace: t.sumberMarketplace || 'Master DB',
          campaignName:
            scheduleCampaignName.trim() ||
            templates.find((tpl) => tpl.id === selectedTemplateId)?.name ||
            'Broadcast Langsung',
          preview: renderTemplate(messageTemplate, t),
          channel: 'WAHA Broadcast (Browser)',
          status: 'ONGOING',
          occurredAt: 'Sedang diproses...',
        }))
    : [];

  const allCombinedLogs: BroadcastSentLogRow[] = [...liveBrowserOngoingLogs, ...sentLogs];
  const logCounts = allCombinedLogs.reduce(
    (acc, item) => {
      const st = String(item.status || '').toUpperCase();
      if (st === 'FAILED') acc.failed++;
      else if (st === 'ONGOING') acc.ongoing++;
      else acc.delivered++;
      return acc;
    },
    { delivered: 0, ongoing: 0, failed: 0 }
  );

  const filteredSentLogs = allCombinedLogs.filter((item) => {
    if (logStatusFilter === 'all') return true;
    const st = String(item.status || '').toUpperCase();
    if (logStatusFilter === 'DELIVERED') return st === 'DELIVERED' || st === 'SENT';
    return st === logStatusFilter;
  });

  const handleExportSentLogsCsv = () => {
    if (filteredSentLogs.length === 0) return;
    const headers = [
      'Nama Customer',
      'No WhatsApp',
      'Tanggal (WIB)',
      'Marketplace',
      'Keterangan Status',
      'Campaign',
      'Mode',
      'Template Copywriting',
    ];
    const csvLines = [
      headers.join(','),
      ...filteredSentLogs.map((l) => {
        const st = String(l.status || '').toUpperCase();
        const statusLabel = st === 'FAILED' ? 'FAILED' : st === 'ONGOING' ? 'ONGOING' : 'DELIVERED';
        return [
          `"${String(l.nama || '').replace(/"/g, '""')}"`,
          l.phone,
          `"${String(l.occurredAt || '').replace(/"/g, '""')}"`,
          `"${String(l.marketplace || '-').replace(/"/g, '""')}"`,
          statusLabel,
          `"${String(l.campaignName || '').replace(/"/g, '""')}"`,
          `"${String(l.channel || '').replace(/"/g, '""')}"`,
          `"${String(l.preview || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`,
        ].join(',');
      }),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riwayat_broadcast_scentplus_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- #9 Save Scheduled Broadcast to NocoDB ---
  const handleCreateSchedule = async () => {
    if (targets.length === 0 || isSavingSchedule) return;
    if (!scheduleDateTime) {
      setBatchStatusMsg({ tone: 'rose', text: 'Pilih tanggal dan jam kirim terlebih dahulu.' });
      return;
    }

    const { minSec, maxSec } = getDelayRange();
    const { batchSize, cooldownSec } = getBatchConfig();
    setIsSavingSchedule(true);
    setBatchStatusMsg(null);
    try {
      const res = await fetch('/api/broadcast/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignName:
            scheduleCampaignName.trim() ||
            `Broadcast ${targets.length} Kontak (${
              audienceSource === 'import-file' ? importedFileName || 'Import' : 'Master DB'
            })`,
          scheduledAt: new Date(scheduleDateTime).toISOString(),
          delayMinSec: minSec,
          delayMaxSec: maxSec,
          batchSize,
          batchCooldownSec: cooldownSec,
          templateText: messageTemplate,
          media: broadcastMedia
            ? {
                filename: broadcastMedia.filename,
                mimetype: broadcastMedia.mimetype,
                data: broadcastMedia.dataBase64,
              }
            : null,
          targets,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBatchStatusMsg({
          tone: 'rose',
          text: json.error || `Gagal menyimpan jadwal broadcast (HTTP ${res.status})`,
        });
        return;
      }

      setShowScheduleForm(false);
      setScheduleCampaignName('');
      setBatchStatusMsg({
        tone: 'emerald',
        text: `Jadwal broadcast berhasil disimpan untuk ${formatDateTimeWIB(
          new Date(scheduleDateTime).toISOString()
        )} WIB!`,
      });
      loadSchedules(false);
    } catch (err: unknown) {
      setBatchStatusMsg({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal menyimpan jadwal broadcast',
      });
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleRunScheduleNow = async (id: number) => {
    if (runningScheduleId !== null) return;
    setRunningScheduleId(id);
    try {
      const res = await fetch(`/api/broadcast/schedules?runId=${id}`);
      const json = await res.json();
      if (json.ok) {
        setBatchStatusMsg({
          tone: 'emerald',
          text: `Eksekusi jadwal #${id}: ${json.sentCount}/${json.totalTargets} terkirim (Status: ${json.status}).`,
        });
      } else {
        setBatchStatusMsg({
          tone: 'rose',
          text: json.error || 'Gagal menjalankan jadwal broadcast.',
        });
      }
      loadSchedules(false);
      loadSentLogs(true);
      loadTargets();
    } finally {
      setRunningScheduleId(null);
    }
  };

  const handleStopSchedule = async (id: number) => {
    if (stoppingScheduleId !== null) return;
    setStoppingScheduleId(id);
    try {
      const res = await fetch(`/api/broadcast/schedules?id=${id}&action=stop`, {
        method: 'PATCH',
      });
      const json = await res.json();
      if (json.ok) {
        setSchedules((prev) =>
          prev.map((s) =>
            s.Id === id ? { ...s, Status: 'STOPPED', LastError: 'Dihentikan manual oleh admin' } : s
          )
        );
        setBatchStatusMsg({
          tone: 'amber',
          text: `Jadwal broadcast #${id} berhasil dihentikan! Sisa antrean tidak akan dikirim.`,
        });
      } else {
        setBatchStatusMsg({
          tone: 'rose',
          text: json.error || 'Gagal menghentikan jadwal broadcast.',
        });
      }
    } catch {
      setBatchStatusMsg({
        tone: 'rose',
        text: 'Gagal terhubung ke server untuk menghentikan jadwal.',
      });
    } finally {
      setStoppingScheduleId(null);
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    try {
      const res = await fetch(`/api/broadcast/schedules?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.ok) {
        setSchedules((prev) => prev.filter((s) => s.Id !== id));
      }
    } catch {
      // ignore
    }
  };

  const handleExportBroadcastCsv = () => {
    const headers = [
      'Nama Customer',
      'Kontak WhatsApp',
      'Provinsi',
      'Sumber Marketplace',
      'Produk Favorit',
      'Total Belanja Rp',
      'Pesan Broadcast Personal',
    ];
    const lines = [
      headers.join(','),
      ...targets.map((r) => {
        const msg = renderTemplate(messageTemplate, r);
        return [
          `"${r.nama.replace(/"/g, '""')}"`,
          r.kontak,
          `"${r.provinsi.replace(/"/g, '""')}"`,
          `"${r.sumberMarketplace.replace(/"/g, '""')}"`,
          `"${r.produkFavorit.replace(/"/g, '""')}"`,
          r.totalBelanjaRp,
          `"${msg.replace(/"/g, '""').replace(/\n/g, ' ')}"`,
        ].join(',');
      }),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `broadcast_batch_${targets.length}_siap_kirim.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const previewRecord = targets[0];
  const sentInCurrentBatch = targets.filter((t) => sentIds.has(t.id)).length;

  return (
    <div className="space-y-4">
      {/* Hidden File Inputs */}
      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleImportFile}
        className="hidden"
      />
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*"
        onChange={handleSelectBroadcastMedia}
        className="hidden"
      />

      {/* SOP Anti-Banned Top Banner */}
      <div className="bg-emerald-50/90 border border-emerald-200/80 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#127a60] shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-bold text-emerald-950">
              Broadcast Center Pro · WA Business Tri (Import Excel/CSV · Gambar · Jeda Aman · Jadwal Otomatis)
            </div>
            <p className="text-2xs text-emerald-800 mt-0.5">
              Bisa kirim ke target <strong>Customer Profiling</strong> atau <strong>Import File Excel/CSV baru</strong>,
              lampirkan gambar promo, atur jeda antar pesan, dan jadwalkan kirim besok / minggu depan.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-2xs px-2.5 py-1 rounded-xl bg-white border border-emerald-200 font-mono font-bold text-[#127a60]">
            Terkirim Sesi Ini: {sentInCurrentBatch}/{targets.length}
          </span>
        </div>
      </div>

      {/* Batch Status Feedback Banner */}
      {batchStatusMsg && (
        <div
          className={`rounded-2xl p-3.5 text-xs border flex items-center justify-between gap-3 ${
            batchStatusMsg.tone === 'emerald'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : batchStatusMsg.tone === 'amber'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{batchStatusMsg.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isSendingBatch && (
              <button
                type="button"
                onClick={handleStopBatch}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-2xs font-bold shadow-2xs transition"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Broadcast</span>
              </button>
            )}
            {!isSendingBatch && (
              <button
                type="button"
                onClick={() => setBatchStatusMsg(null)}
                className="opacity-60 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Step 1 + Step 2: Audience & Template */}
        <div className="lg:col-span-7 space-y-4">
          {/* Step 1: Audience Source (Master DB vs Import Excel/CSV) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#127a60]" />
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  1. Sumber Target Broadcast
                </h3>
              </div>

              {/* Source Switcher Pills */}
              <div className="inline-flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setAudienceSource('master-db')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-2xs font-semibold transition ${
                    audienceSource === 'master-db'
                      ? 'bg-[#127a60] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Database className="w-3 h-3" />
                  <span>Customer Profiling</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAudienceSource('import-file')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-2xs font-semibold transition ${
                    audienceSource === 'import-file'
                      ? 'bg-[#127a60] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSpreadsheet className="w-3 h-3" />
                  <span>
                    Import Excel / CSV
                    {importedTargets.length > 0 ? ` (${importedTargets.length})` : ''}
                  </span>
                </button>
              </div>
            </div>

            {audienceSource === 'master-db' ? (
              <>
                <div className="flex items-center justify-between text-2xs">
                  <span className="text-slate-500">Filter langsung dari 348.688 customer NocoDB (2022–2026)</span>
                  <span className="font-mono font-bold text-[#127a60] bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200/80">
                    {isLoading ? 'Menghitung...' : `${formatNumber(totalMatched)} customer cocok`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={tahun}
                    onChange={(e) => setTahun(e.target.value as TahunFilter)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="loyal">Prioritas 1: Loyal Lintas Tahun (8.980)</option>
                    <option value="2026">Prioritas 2: Aktif 2026 WA Commerce (2.430)</option>
                    <option value="2025">Prioritas 3: Aktif 2025 (22.631)</option>
                    <option value="2025_only">Baru di 2025 Saja (19.726)</option>
                    <option value="2024_only">Prioritas 4: Win-Back 2024 (224.287)</option>
                    <option value="2023_only">Prioritas 5: Ultra Win-Back 2023 (83.877)</option>
                    <option value="2022_only">Prioritas 6: Ultra Win-Back 2022 (10.095)</option>
                    <option value="all">Semua Tahun 2022–2026 (348.688)</option>
                  </select>

                  <select
                    value={tier}
                    onChange={(e) => setTier(e.target.value as TierFilter)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="all">Semua Tier Belanja</option>
                    <option value="top">Top Spender (≥ Rp 5 Juta)</option>
                    <option value="high">High Spender (Rp 3 – 5 Juta)</option>
                    <option value="mid">Mid Spender (Rp 1 – 3 Juta)</option>
                    <option value="repeat">Repeat Buyer (≥ 2 Order)</option>
                    <option value="new_buyer">New Buyer (1 Order)</option>
                  </select>

                  <select
                    aria-label="Filter Tipe Buyer"
                    value={buyerType}
                    onChange={(e) => setBuyerType(e.target.value as BuyerTypeFilter)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="all">Semua Tipe Buyer (Retail + Reseller)</option>
                    <option value="retail">B2C Retail (End-User)</option>
                    <option value="reseller">B2B Reseller (≥ 15 pcs/order)</option>
                  </select>

                  {/* Filter Frekuensi Order (Preset + Custom Min-Max) */}
                  <div className="space-y-1.5">
                    <select
                      aria-label="Filter Frekuensi Order"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value as FrequencyFilter)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                    >
                      {FREQUENCY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    {frequency === 'custom' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={freqMinInput}
                          onChange={(e) => setFreqMinInput(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="Min order (cth: 2)"
                          className="w-full px-2.5 py-1.5 text-2xs font-mono rounded-lg border border-emerald-200 bg-emerald-50/40 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#127a60]"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          value={freqMaxInput}
                          onChange={(e) => setFreqMaxInput(e.target.value.replace(/[^0-9]/g, ''))}
                          placeholder="Max order (cth: 8)"
                          className="w-full px-2.5 py-1.5 text-2xs font-mono rounded-lg border border-emerald-200 bg-emerald-50/40 text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#127a60]"
                        />
                      </div>
                    )}
                  </div>

                  <select
                    aria-label="Filter Channel & Marketplace"
                    value={marketplace}
                    onChange={(e) => setMarketplace(e.target.value)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="all">Semua Channel (Marketplace + WA Commerce)</option>
                    <option value="__MARKETPLACE_ONLY__">Semua Marketplace (Non-WA Commerce)</option>
                    {MARKETPLACE_OPTIONS.map((mp) => (
                      <option key={mp} value={mp}>
                        {mp}
                      </option>
                    ))}
                  </select>

                  <select
                    value={provinsi}
                    onChange={(e) => setProvinsi(e.target.value)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="all">Semua Provinsi (33)</option>
                    <option value="__EMPTY__">Tanpa Provinsi / Belum Terisi</option>
                    {INDONESIA_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  {/* Searchable Variant Combobox */}
                  <div ref={varianDropdownRef} className="relative">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        value={
                          isVarianDropdownOpen
                            ? varianSearchInput
                            : varian === 'all'
                              ? ''
                              : POPULAR_VARIANTS.find((v) => v.value === varian)?.label || varian
                        }
                        onFocus={() => {
                          setIsVarianDropdownOpen(true);
                          setVarianSearchInput(varian === 'all' ? '' : varian);
                        }}
                        onChange={(e) => {
                          setVarianSearchInput(e.target.value);
                          setIsVarianDropdownOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const trimmed = varianSearchInput.trim();
                            setVarian(trimmed ? trimmed : 'all');
                            setIsVarianDropdownOpen(false);
                          } else if (e.key === 'Escape') {
                            setIsVarianDropdownOpen(false);
                          }
                        }}
                        placeholder="Cari varian parfum (cth: HRNY, Stay, Warm)..."
                        className="w-full pl-8 pr-8 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                      />
                      {varian !== 'all' || varianSearchInput ? (
                        <button
                          type="button"
                          onClick={() => {
                            setVarian('all');
                            setVarianSearchInput('');
                            setIsVarianDropdownOpen(false);
                          }}
                          className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600"
                          title="Reset filter varian"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
                      )}
                    </div>

                    {isVarianDropdownOpen && (
                      <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setVarian('all');
                            setVarianSearchInput('');
                            setIsVarianDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between ${
                            varian === 'all' ? 'bg-emerald-50 text-[#127a60] font-bold' : 'text-slate-700'
                          }`}
                        >
                          <span>Semua Varian Parfum</span>
                          {varian === 'all' && <Check className="w-3.5 h-3.5" />}
                        </button>

                        {varianSearchInput.trim() !== '' && (
                          <button
                            type="button"
                            onClick={() => {
                              setVarian(varianSearchInput.trim());
                              setIsVarianDropdownOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 bg-emerald-50/60 hover:bg-emerald-100/70 text-[#127a60] font-semibold border-y border-emerald-100 flex items-center gap-1.5"
                          >
                            <Search className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              Cari bebas varian: &ldquo;{varianSearchInput.trim()}&rdquo;
                            </span>
                          </button>
                        )}

                        {POPULAR_VARIANTS.filter((v) => {
                          const q = varianSearchInput.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            v.label.toLowerCase().includes(q) || v.value.toLowerCase().includes(q)
                          );
                        }).map((v) => {
                          const isSelected = varian === v.value;
                          return (
                            <button
                              key={v.value}
                              type="button"
                              onClick={() => {
                                setVarian(v.value);
                                setVarianSearchInput(v.label);
                                setIsVarianDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between ${
                                isSelected
                                  ? 'bg-emerald-50 text-[#127a60] font-bold'
                                  : 'text-slate-700'
                              }`}
                            >
                              <span className="truncate">{v.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <select
                      value={batchLimit}
                      onChange={(e) => setBatchLimit(Number(e.target.value))}
                      className="flex-1 min-w-0 w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                    >
                      <option value={25}>Batch: 25 Kontak (Sangat Aman)</option>
                      <option value={50}>Batch: 50 Kontak (Aman)</option>
                      <option value={100}>Batch: 100 Kontak (Standar Harian)</option>
                      <option value={200}>Batch: 200 Kontak (Split 2 CS)</option>
                    </select>
                    <button
                      type="button"
                      onClick={loadTargets}
                      disabled={isLoading}
                      className="shrink-0 p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
                      title="Muat ulang daftar target"
                    >
                      <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {/* Anti-Duplicate / Exclude Blasted Filter (Solusi #3 Mas Tri) */}
                  <select
                    aria-label="Filter Anti-Ulang Broadcast"
                    value={excludeBlasted}
                    onChange={(e) => setExcludeBlasted(e.target.value as BroadcastStatusFilter)}
                    className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-emerald-300 bg-emerald-50/70 text-emerald-950 font-semibold focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                  >
                    <option value="30d">Anti-Ulang: Belum Di-Blast 30 Hari Terakhir (Rekomendasi)</option>
                    <option value="7d">Anti-Ulang: Belum Di-Blast 7 Hari Terakhir</option>
                    <option value="14d">Anti-Ulang: Belum Di-Blast 14 Hari Terakhir</option>
                    <option value="never">Anti-Ulang: Belum Pernah Di-Blast Sama Sekali</option>
                    <option value="all">Semua Customer (Termasuk yang Sudah Pernah Di-Blast)</option>
                    <option value="blasted_only">Hanya Customer yang Sudah Pernah Di-Blast</option>
                  </select>
                </div>

                {/* Batch Continuity / Paging Control (Lanjutkan Batch Berikutnya) */}
                {totalMatched > batchLimit && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-2xs">
                    <span className="text-slate-600">
                      Posisi Batch:{' '}
                      <strong className="text-slate-900 font-mono">
                        Batch {batchPage + 1}
                      </strong>{' '}
                      (Data #{formatNumber(batchPage * batchLimit + 1)}–
                      {formatNumber(Math.min((batchPage + 1) * batchLimit, totalMatched))} dari{' '}
                      <strong className="text-[#127a60] font-mono">
                        {formatNumber(totalMatched)}
                      </strong>{' '}
                      yang cocok)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={batchPage === 0 || isLoading}
                        onClick={() => setBatchPage((p) => Math.max(0, p - 1))}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3 h-3" />
                        <span>Batch Prev</span>
                      </button>
                      <button
                        type="button"
                        disabled={(batchPage + 1) * batchLimit >= totalMatched || isLoading}
                        onClick={() => setBatchPage((p) => p + 1)}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#127a60] font-semibold disabled:opacity-40"
                      >
                        <span>Lanjut Batch {batchPage + 2}</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

                {batchLimit > 100 && (
                  <div className="text-2xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      Batch 200 kontak sebaiknya gunakan jeda <strong>Acak Aman (5–12 detik)</strong>{' '}
                      atau dibagi ke 2 jadwal berbeda.
                    </span>
                  </div>
                )}
              </>
            ) : (
              /* Import Excel / CSV Panel */
              <div className="space-y-3">
                <div className="p-4 rounded-xl border-2 border-dashed border-emerald-200 bg-emerald-50/30 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-100 text-[#127a60] flex items-center justify-center shrink-0">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {importedFileName
                          ? `File aktif: ${importedFileName} (${formatNumber(
                              importedTargets.length
                            )} kontak)`
                          : 'Upload File Excel (.xlsx / .xls) atau CSV'}
                      </div>
                      <p className="text-2xs text-slate-500 mt-0.5">
                        Wajib punya kolom <strong>Nama</strong> &amp; <strong>WhatsApp</strong>{' '}
                        (otomatis ubah 08 → 628 &amp; hapus duplikat).
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => importInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-2xs font-semibold transition"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Pilih File</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadImportTemplate}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-2xs font-semibold transition"
                      title="Download contoh file Excel siap isi"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Template</span>
                    </button>
                  </div>
                </div>

                {importError && (
                  <div className="text-2xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{importError}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Copywriting Template Studio + Media Gambar */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#127a60]" />
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  2. Template Copywriting &amp; Media Gambar
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => mediaInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#127a60] border border-emerald-200 text-2xs font-semibold transition"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{broadcastMedia ? 'Ganti Gambar' : 'Tambah Gambar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(messageTemplate);
                    setCopiedTemplate(true);
                    setTimeout(() => setCopiedTemplate(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-2xs text-slate-500 hover:text-[#127a60] font-semibold"
                >
                  {copiedTemplate ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedTemplate ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            </div>

            {/* Uploaded Broadcast Image Strip */}
            {broadcastMedia && (
              <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={broadcastMedia.previewUrl}
                    alt="Media Broadcast"
                    className="w-12 h-12 rounded-lg object-cover border border-emerald-200 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {broadcastMedia.filename}
                    </div>
                    <div className="text-3xs text-emerald-700">
                      Gambar aktif · {(broadcastMedia.sizeBytes / 1024).toFixed(0)} KB · Teks di
                      bawah akan dikirim sebagai caption
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBroadcastMedia(null)}
                  className="p-1.5 rounded-lg hover:bg-rose-100 text-slate-500 hover:text-rose-700 shrink-0"
                  title="Hapus gambar broadcast"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Template Manager Toolbar + Pills (Create, Save, Edit, Delete) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-3xs font-bold uppercase tracking-wider text-slate-500">
                  Template Tersimpan ({templates.length})
                </span>
                <div className="flex items-center gap-1.5">
                  {templates.find((t) => t.id === selectedTemplateId)?.body !== messageTemplate && (
                    <button
                      type="button"
                      onClick={handleQuickSaveActiveTemplate}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-3xs font-bold transition"
                    >
                      <Save className="w-3 h-3" />
                      <span>Simpan Perubahan</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenCreateTemplate}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#127a60] border border-emerald-200 text-3xs font-bold transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Buat Template Baru</span>
                  </button>
                </div>
              </div>

              {templateFeedback && (
                <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-3xs font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{templateFeedback}</span>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl) => {
                  const active = selectedTemplateId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className={`inline-flex items-center rounded-xl border transition overflow-hidden ${
                        active
                          ? 'bg-[#127a60] text-white border-[#127a60]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPreset(tpl)}
                        className="px-2.5 py-1.5 text-2xs font-semibold text-left"
                        title={tpl.tag ? `${tpl.name} (${tpl.tag})` : tpl.name}
                      >
                        {tpl.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditTemplate(tpl)}
                        className={`p-1.5 transition ${
                          active
                            ? 'hover:bg-white/15 text-emerald-100 hover:text-white'
                            : 'hover:bg-slate-200 text-slate-400 hover:text-slate-700'
                        }`}
                        title={`Edit template "${tpl.name}"`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl)}
                        className={`p-1.5 pr-2 transition ${
                          active
                            ? 'hover:bg-rose-500/40 text-emerald-100 hover:text-white'
                            : 'hover:bg-rose-100 text-slate-400 hover:text-rose-600'
                        }`}
                        title={`Hapus template "${tpl.name}"`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Inline Create / Edit Template Form */}
              {templateFormMode !== 'closed' && (
                <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-2xs font-bold text-emerald-900">
                      {templateFormMode === 'edit' ? 'Edit Template Broadcast' : 'Buat Template Broadcast Baru'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTemplateFormMode('closed')}
                      className="p-1 rounded-lg hover:bg-emerald-100 text-slate-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={templateNameInput}
                      onChange={(e) => setTemplateNameInput(e.target.value)}
                      placeholder="Nama template (cth: Promo Payday Mei)..."
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#127a60]"
                    />
                    <input
                      type="text"
                      value={templateTagInput}
                      onChange={(e) => setTemplateTagInput(e.target.value)}
                      placeholder="Tag / Kategori (opsional, cth: Flash Sale)..."
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#127a60]"
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={templateBodyInput}
                    onChange={(e) => setTemplateBodyInput(e.target.value)}
                    placeholder="Tulis copywriting broadcast di sini... Bisa pakai {nama}, {varian}, {marketplace}, {provinsi}"
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#127a60] leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 text-3xs text-slate-500">
                      <span>Sisipkan:</span>
                      {['{nama}', '{varian}', '{marketplace}', '{provinsi}'].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setTemplateBodyInput((prev) => `${prev}${v}`)}
                          className="px-1.5 py-0.5 rounded bg-white hover:bg-emerald-100 text-slate-700 border border-slate-200 font-mono transition"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTemplateFormMode('closed')}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-2xs font-semibold"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={!templateNameInput.trim() || !templateBodyInput.trim()}
                        onClick={handleSaveTemplateForm}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#127a60] hover:bg-[#0D5C48] text-white text-2xs font-bold disabled:opacity-40 transition"
                      >
                        <Save className="w-3 h-3" />
                        <span>{templateFormMode === 'edit' ? 'Simpan Perubahan' : 'Simpan Template'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <textarea
              rows={5}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              className="w-full p-3 text-xs rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60] leading-relaxed"
            />

            <div className="flex flex-wrap items-center gap-1.5 text-3xs text-slate-500">
              <span>Klik untuk sisipkan variabel:</span>
              {['{nama}', '{varian}', '{marketplace}', '{provinsi}'].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setMessageTemplate((prev) => `${prev}${v}`)}
                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-emerald-50 hover:text-[#127a60] text-slate-700 font-mono transition"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Live WhatsApp Preview + Delay Control + Send / Schedule Actions */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Preview &amp; Eksekusi Broadcast
            </h3>
            <span className="text-3xs text-slate-400">
              Contoh: {previewRecord ? previewRecord.nama : 'Andi (Sample)'}
            </span>
          </div>

          <div className="flex-1 rounded-2xl bg-[#EFEAE2] border border-slate-200/80 p-4 flex flex-col justify-between min-h-[300px]">
            {/* WhatsApp Preview Bubble (with optional image) */}
            <div className="bg-[#D9FDD3] text-slate-900 rounded-2xl rounded-tr-sm p-3 text-xs shadow-2xs self-end max-w-[92%] border border-emerald-200/60 space-y-2">
              {broadcastMedia && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={broadcastMedia.previewUrl}
                    alt="Preview Gambar Broadcast"
                    className="rounded-xl max-h-48 w-full object-cover border border-black/10"
                  />
                </>
              )}
              <div className="whitespace-pre-wrap leading-relaxed">
                {renderTemplate(messageTemplate, previewRecord)}
              </div>
              <div className="text-right text-3xs text-emerald-700/70">09:45 ✓✓</div>
            </div>

            {/* Delay Settings + Action Buttons */}
            <div className="mt-4 pt-3 border-t border-black/10 space-y-2.5">
              {/* #8 Pengaturan Delay Interval & Jeda Batch (Manual Input + Quick Presets, maks 600 dtk) */}
              <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-2xs space-y-3 overflow-hidden">
                {/* A. Delay Interval (Per Pesan) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-2xs font-bold text-slate-800 whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5 text-[#127a60] shrink-0" />
                      <span>Delay Interval</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 text-[#127a60] font-mono text-3xs font-semibold whitespace-nowrap">
                      {getDelayRange().label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0 space-y-1">
                      <label className="block text-3xs font-medium text-slate-500">
                        Min (1–600)
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={isSendingBatch}
                          value={delayMinInput}
                          onChange={(e) =>
                            setDelayMinInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))
                          }
                          onBlur={() =>
                            setDelayMinInput(String(clampInt(delayMinInput, 5, 1, MAX_DELAY_SEC)))
                          }
                          className="w-full min-w-0 pl-2.5 pr-9 py-1.5 text-xs font-mono font-semibold text-slate-900 rounded-lg border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60] disabled:opacity-60"
                          placeholder="5"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-3xs font-medium text-slate-400">
                          dtk
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <label className="block text-3xs font-medium text-slate-500">
                        Max (1–600)
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={isSendingBatch}
                          value={delayMaxInput}
                          onChange={(e) =>
                            setDelayMaxInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))
                          }
                          onBlur={() =>
                            setDelayMaxInput(String(clampInt(delayMaxInput, 12, 1, MAX_DELAY_SEC)))
                          }
                          className="w-full min-w-0 pl-2.5 pr-9 py-1.5 text-xs font-mono font-semibold text-slate-900 rounded-lg border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60] disabled:opacity-60"
                          placeholder="12"
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-3xs font-medium text-slate-400">
                          dtk
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Presets Delay */}
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { label: '5–12 dtk', min: '5', max: '12' },
                      { label: '10–20 dtk', min: '10', max: '20' },
                      { label: '5 dtk', min: '5', max: '5' },
                      { label: '15 dtk', min: '15', max: '15' },
                      { label: '60 dtk', min: '60', max: '60' },
                    ].map((p) => {
                      const active = delayMinInput === p.min && delayMaxInput === p.max;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          disabled={isSendingBatch}
                          onClick={() => {
                            setDelayMinInput(p.min);
                            setDelayMaxInput(p.max);
                          }}
                          className={`px-2 py-0.5 rounded-md text-3xs font-semibold border transition disabled:opacity-50 ${
                            active
                              ? 'bg-[#127a60] text-white border-[#127a60]'
                              : 'bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-[#127a60] border-slate-200'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* B. Jeda Batch (Istirahat Berkala) */}
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-2xs font-bold text-slate-800 whitespace-nowrap">
                      <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Jeda Batch</span>
                    </span>
                    <button
                      type="button"
                      disabled={isSendingBatch}
                      onClick={() => setBatchEnabled((v) => !v)}
                      className={`px-2.5 py-0.5 rounded-full text-3xs font-bold border transition disabled:opacity-50 ${
                        batchEnabled
                          ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                          : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {batchEnabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>

                  {batchEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="min-w-0 space-y-1">
                          <label className="block text-3xs font-medium text-slate-500">
                            Kirim per Batch
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              inputMode="numeric"
                              disabled={isSendingBatch}
                              value={batchSizeInput}
                              onChange={(e) =>
                                setBatchSizeInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))
                              }
                              onBlur={() =>
                                setBatchSizeInput(String(clampInt(batchSizeInput, 20, 1, 500)))
                              }
                              className="w-full min-w-0 pl-2.5 pr-12 py-1.5 text-xs font-mono font-semibold text-slate-900 rounded-lg border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 disabled:opacity-60"
                              placeholder="20"
                            />
                            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-3xs font-medium text-slate-400">
                              pesan
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0 space-y-1">
                          <label className="block text-3xs font-medium text-slate-500">
                            Istirahat (1–600)
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              inputMode="numeric"
                              disabled={isSendingBatch}
                              value={batchCooldownInput}
                              onChange={(e) =>
                                setBatchCooldownInput(
                                  e.target.value.replace(/[^0-9]/g, '').slice(0, 3)
                                )
                              }
                              onBlur={() =>
                                setBatchCooldownInput(
                                  String(clampInt(batchCooldownInput, 120, 1, MAX_DELAY_SEC))
                                )
                              }
                              className="w-full min-w-0 pl-2.5 pr-9 py-1.5 text-xs font-mono font-semibold text-slate-900 rounded-lg border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 disabled:opacity-60"
                              placeholder="120"
                            />
                            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-3xs font-medium text-slate-400">
                              dtk
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Quick Presets Jeda Batch */}
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { label: '60 dtk (1m)', val: '60' },
                          { label: '120 dtk (2m)', val: '120' },
                          { label: '300 dtk (5m)', val: '300' },
                          { label: '600 dtk (10m)', val: '600' },
                        ].map((p) => {
                          const active = batchCooldownInput === p.val;
                          return (
                            <button
                              key={p.val}
                              type="button"
                              disabled={isSendingBatch}
                              onClick={() => setBatchCooldownInput(p.val)}
                              className={`px-2 py-0.5 rounded-md text-3xs font-semibold border transition disabled:opacity-50 ${
                                active
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border-slate-200'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                {/* C. Estimasi Durasi & Ringkasan Batch */}
                {targets.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-3xs">
                    <span className="text-slate-500 truncate">
                      {targets.length} kontak
                      {getBatchConfig().batchSize > 0
                        ? ` · ${Math.ceil(targets.length / getBatchConfig().batchSize)} batch`
                        : ' · 1 sesi langsung'}
                    </span>
                    <span className="font-semibold text-slate-800 whitespace-nowrap">
                      Estimasi: {getEstimatedDurationLabel()}
                    </span>
                  </div>
                )}
              </div>

              {/* #9 Schedule Broadcast Form (Collapsible) */}
              {showScheduleForm && (
                <div className="bg-white rounded-xl p-3 border border-emerald-300 shadow-2xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-2xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-[#127a60]" />
                      Jadwalkan Broadcast Otomatis
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowScheduleForm(false)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={scheduleCampaignName}
                    onChange={(e) => setScheduleCampaignName(e.target.value)}
                    placeholder="Nama Campaign (contoh: Promo Payday Besok)"
                    className="w-full px-2.5 py-1.5 text-2xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#127a60]"
                  />
                  <div className="space-y-1">
                    <label className="text-3xs font-semibold text-slate-500">
                      Tanggal &amp; Jam Kirim (WIB):
                    </label>
                    <input
                      type="datetime-local"
                      value={scheduleDateTime}
                      onChange={(e) => setScheduleDateTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-2xs rounded-lg border border-slate-200 bg-white text-slate-800 font-mono focus:outline-none focus:border-[#127a60]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isSavingSchedule || targets.length === 0}
                    onClick={handleCreateSchedule}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#127a60] hover:bg-[#0D5C48] text-white text-2xs font-semibold transition disabled:opacity-50"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>
                      {isSavingSchedule
                        ? 'Menyimpan Jadwal...'
                        : `Simpan Jadwal (${targets.length} Kontak)`}
                    </span>
                  </button>
                </div>
              )}

              {/* Primary Action Buttons: Cloud Anti-Mati (Recommended) + Browser Direct + Schedule */}
              <button
                type="button"
                onClick={handleSendViaCloudNow}
                disabled={targets.length === 0 || isSendingCloud || isSendingBatch}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-bold transition shadow-2xs disabled:opacity-50"
                title="Dikirim lewat server Cloud Dokploy — laptop/WiFi boleh dimatikan dan broadcast tetap jalan sampai selesai"
              >
                <Cloud className={`w-4 h-4 ${isSendingCloud ? 'animate-bounce' : ''}`} />
                <span>
                  {isSendingCloud
                    ? 'Mengirim Antrean ke Cloud Server...'
                    : `Kirim via Cloud · Anti-Mati (${targets.length} Kontak)`}
                </span>
              </button>
              <p className="text-3xs text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-2.5 py-1.5 leading-relaxed">
                <strong>Rekomendasi:</strong> Pakai <strong>Kirim via Cloud</strong> agar tetap jalan otomatis di server meski laptop mati / sleep / ganti WiFi. Semua kontak terkirim otomatis dicatat di Riwayat.
              </p>

              <div className="grid grid-cols-2 gap-2">
                {isSendingBatch ? (
                  <button
                    type="button"
                    onClick={handleStopBatch}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-2xs font-bold transition shadow-2xs animate-pulse"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Browser Blast</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendBatchDirectly}
                    disabled={targets.length === 0 || isSendingCloud}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-2xs font-semibold transition disabled:opacity-50"
                    title="Kirim langsung dari tab browser ini (tab harus tetap terbuka, mendukung Jeda Batch custom)"
                  >
                    <Send className="w-3.5 h-3.5 text-[#127a60]" />
                    <span>{`Kirim via Browser (${targets.length})`}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowScheduleForm((v) => !v)}
                  disabled={targets.length === 0 || isSendingBatch || isSendingCloud}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-2xs font-semibold transition disabled:opacity-50 ${
                    showScheduleForm
                      ? 'bg-emerald-900 text-white border-emerald-900'
                      : 'bg-white hover:bg-emerald-50 text-[#127a60] border-emerald-300'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>Jadwalkan Nanti</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleOpenBatchQueueInLiveChat}
                  disabled={targets.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 text-[#127a60] border border-emerald-200 text-2xs font-semibold transition disabled:opacity-50"
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>Antrean di Live Chat</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportBroadcastCsv}
                  disabled={targets.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-2xs font-semibold transition disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV ({targets.length})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Step 3: Scheduled Broadcasts Tracker */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#127a60]" />
            <h3 className="text-xs font-bold text-slate-900">
              3. Jadwal Broadcast Tersimpan ({schedules.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => loadSchedules(false)}
            disabled={isLoadingSchedules}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-2xs font-semibold"
          >
            <RefreshCw className={`w-3 h-3 ${isLoadingSchedules ? 'animate-spin' : ''}`} />
            <span>Refresh Jadwal</span>
          </button>
        </div>

        {schedules.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Belum ada broadcast terjadwal. Klik tombol <strong>Jadwalkan</strong> di atas untuk
            mengatur broadcast besok atau minggu depan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/40 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                  <th className="py-2.5 px-4">Campaign</th>
                  <th className="py-2.5 px-3">Jadwal Kirim (WIB)</th>
                  <th className="py-2.5 px-3">Jeda</th>
                  <th className="py-2.5 px-3">Progres</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {schedules.map((sch) => (
                  <tr key={sch.Id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <span>{sch.CampaignName}</span>
                        {sch.HasMedia && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-[#127a60] border border-emerald-200 text-3xs font-semibold">
                            Gambar
                          </span>
                        )}
                      </div>
                      {sch.LastError && (
                        <div className="text-3xs text-rose-600 truncate max-w-[260px]">
                          {sch.LastError}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-2xs text-slate-700 whitespace-nowrap">
                      {formatDateTimeWIB(sch.ScheduledAt)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-2xs text-slate-600 whitespace-nowrap">
                      <div>
                        {sch.DelayMinSec === sch.DelayMaxSec
                          ? `${sch.DelayMinSec} dtk`
                          : `${sch.DelayMinSec}–${sch.DelayMaxSec} dtk`}
                      </div>
                      {Number(sch.BatchSize) > 0 && Number(sch.BatchCooldownSec) > 0 && (
                        <div className="text-3xs text-slate-400">
                          Batch {sch.BatchSize} · {sch.BatchCooldownSec} dtk
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-2xs text-slate-800 whitespace-nowrap">
                      <strong>{sch.SentCount || 0}</strong> / {sch.TotalTargets || 0}
                      {sch.FailedCount > 0 && (
                        <span className="text-rose-600 ml-1">({sch.FailedCount} gagal)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-3xs font-bold border ${
                          sch.Status === 'DONE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : sch.Status === 'RUNNING'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : sch.Status === 'STOPPED'
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : sch.Status === 'FAILED'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {sch.Status === 'DONE'
                          ? 'Selesai'
                          : sch.Status === 'RUNNING'
                          ? 'Sedang Kirim'
                          : sch.Status === 'STOPPED'
                          ? 'Dihentikan'
                          : sch.Status === 'FAILED'
                          ? 'Gagal'
                          : 'Terjadwal'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {(sch.Status === 'SCHEDULED' || sch.Status === 'RUNNING') && (
                          <button
                            type="button"
                            disabled={stoppingScheduleId === sch.Id}
                            onClick={() => handleStopSchedule(sch.Id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white border border-rose-600 text-3xs font-semibold transition disabled:opacity-50"
                            title="Hentikan broadcast terjadwal ini"
                          >
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>
                              {stoppingScheduleId === sch.Id ? 'Stopping...' : 'Stop'}
                            </span>
                          </button>
                        )}
                        {(sch.Status === 'SCHEDULED' || sch.Status === 'FAILED') && (
                          <button
                            type="button"
                            disabled={runningScheduleId !== null}
                            onClick={() => handleRunScheduleNow(sch.Id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-[#127a60] text-[#127a60] hover:text-white border border-emerald-200 text-3xs font-semibold transition disabled:opacity-50"
                            title="Jalankan jadwal ini sekarang"
                          >
                            <Play className="w-3 h-3" />
                            <span>
                              {runningScheduleId === sch.Id ? 'Jalan...' : 'Jalankan'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(sch.Id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          title="Hapus jadwal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Step 4: Interactive Batch Queue */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#127a60]" />
            <h3 className="text-xs font-bold text-slate-900">
              4. Antrean Target Siap Kirim ({targets.length} Kontak{' '}
              {audienceSource === 'import-file' ? 'dari File Import' : 'Customer Profiling'})
            </h3>
          </div>
          {audienceSource === 'master-db' && (
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOption)}
              className="px-2.5 py-1 text-2xs rounded-lg border border-slate-200 bg-white text-slate-700 font-medium"
            >
              <option value="-Total Belanja Rp">Prioritas: Belanja Tertinggi</option>
              <option value="-Total Order">Prioritas: Order Terbanyak</option>
              <option value="-Terakhir Belanja">Prioritas: Paling Baru Belanja</option>
            </select>
          )}
        </div>

        {errorMsg && audienceSource === 'master-db' && (
          <div className="p-3 text-xs text-rose-700 bg-rose-50">{errorMsg}</div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/40 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                <th className="py-2.5 px-4">Customer &amp; WA</th>
                <th className="py-2.5 px-3">Belanja &amp; Tier</th>
                <th className="py-2.5 px-3">Varian Favorit</th>
                <th className="py-2.5 px-3">Marketplace</th>
                <th className="py-2.5 px-3">Provinsi</th>
                <th className="py-2.5 px-4 text-right">Aksi Live Chat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {audienceSource === 'master-db' && isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Memuat antrean target dari Customer Profiling...
                  </td>
                </tr>
              ) : targets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    {audienceSource === 'import-file'
                      ? 'Belum ada file Excel/CSV yang di-upload. Klik tombol "Pilih File" di atas.'
                      : 'Tidak ada customer yang cocok dengan filter target ini.'}
                  </td>
                </tr>
              ) : (
                targets.map((rec, idx) => {
                  const isSent = sentIds.has(rec.id);
                  const badge = getSpendTierBadge(rec.totalBelanjaRp, rec.totalOrder);
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-slate-50/80 transition ${
                        isSent ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900">{rec.nama}</span>
                          {rec.terakhirBroadcast && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-3xs font-mono"
                              title={`Terakhir menerima broadcast pada ${rec.terakhirBroadcast} WIB`}
                            >
                              Blast: {rec.terakhirBroadcast}
                            </span>
                          )}
                        </div>
                        <div className="text-2xs text-slate-500 font-mono">{rec.kontak}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {rec.totalBelanjaRp > 0 ? (
                          <>
                            <div className="font-bold font-mono text-slate-900">
                              {formatCurrencyIDR(rec.totalBelanjaRp)}
                            </div>
                            <span
                              className={`inline-block mt-0.5 text-3xs px-1.5 py-0.5 rounded border font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </>
                        ) : (
                          <span className="inline-block text-3xs px-2 py-0.5 rounded border bg-slate-100 text-slate-600 border-slate-200 font-semibold">
                            Kontak Import
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="text-slate-700 font-medium truncate block max-w-[190px]">
                          {rec.produkFavorit || '-'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-2xs text-slate-600">
                        {rec.sumberMarketplace || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-2xs text-slate-600">
                        {rec.provinsi || '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenSingleInLiveChat(rec, idx)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-2xs font-semibold transition border ${
                            isSent
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-emerald-50 hover:bg-[#127a60] text-[#127a60] hover:text-white border-emerald-200/80'
                          }`}
                        >
                          {isSent ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Terkirim</span>
                            </>
                          ) : (
                            <>
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Buka di Live Chat</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* Step 5: Permanent Broadcast Sent Audit Log (Riwayat Terkirim — Solusi #2 Mas Tri) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#127a60]" />
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  5. Riwayat Broadcast · Audit Log Permanen ({formatNumber(sentLogsTotal + liveBrowserOngoingLogs.length)})
                </h3>
                <p className="text-3xs text-slate-500">
                  Lengkap dengan Nama, Nomor WA, Tanggal, Marketplace, Status (Delivered / Ongoing / Failed), &amp; Template Copywriting
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearchInput}
                  onChange={(e) => setLogSearchInput(e.target.value)}
                  placeholder="Cari nama / No. WA / marketplace..."
                  className="pl-8 pr-2.5 py-1 text-2xs rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-[#127a60] w-52"
                />
              </div>

              <button
                type="button"
                onClick={handleExportSentLogsCsv}
                disabled={filteredSentLogs.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-2xs font-semibold disabled:opacity-40"
              >
                <Download className="w-3 h-3" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={() => loadSentLogs(false)}
                disabled={isLoadingLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-2xs font-semibold"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Status Filter Pills: Semua / Delivered / Ongoing / Failed */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Semua', count: allCombinedLogs.length, activeCls: 'bg-slate-800 text-white border-slate-800' },
                { id: 'DELIVERED', label: 'Delivered', count: logCounts.delivered, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                { id: 'ONGOING', label: 'Ongoing', count: logCounts.ongoing, activeCls: 'bg-amber-500 text-white border-amber-500' },
                { id: 'FAILED', label: 'Failed', count: logCounts.failed, activeCls: 'bg-rose-600 text-white border-rose-600' },
              ] as const
            ).map((pill) => {
              const isActive = logStatusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setLogStatusFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-3xs font-bold border transition ${
                    isActive
                      ? pill.activeCls
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full font-mono ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredSentLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            {isLoadingLogs
              ? 'Memuat riwayat broadcast dari NocoDB...'
              : 'Belum ada riwayat broadcast sesuai filter ini. Setiap pesan yang dikirim via Cloud maupun Browser otomatis tercatat permanen di sini.'}
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead className="sticky top-0 bg-slate-50 z-10">
                <tr className="border-b border-slate-200/80 text-3xs uppercase tracking-wider text-slate-500 font-semibold">
                  <th className="py-2.5 px-4">Nama</th>
                  <th className="py-2.5 px-3">Nomor WA</th>
                  <th className="py-2.5 px-3">Tanggal (WIB)</th>
                  <th className="py-2.5 px-3">Marketplace</th>
                  <th className="py-2.5 px-3">Keterangan Status</th>
                  <th className="py-2.5 px-4">Template Copywriting</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredSentLogs.map((log) => {
                  const st = String(log.status || '').toUpperCase();
                  const isFailed = st === 'FAILED';
                  const isOngoing = st === 'ONGOING';
                  const mpLower = String(log.marketplace || '').toLowerCase();
                  const mpBadgeCls = mpLower.includes('shopee')
                    ? 'bg-orange-50 text-orange-700 border-orange-200'
                    : mpLower.includes('tiktok')
                      ? 'bg-slate-900 text-white border-slate-800'
                      : mpLower.includes('wa') || mpLower.includes('whatsapp')
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : mpLower.includes('tokopedia')
                          ? 'bg-green-50 text-green-700 border-green-200'
                          : mpLower.includes('lazada')
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{log.nama}</div>
                        <div className="text-3xs text-slate-400">
                          {log.channel.includes('Cloud') ? 'Cloud Server' : 'Browser'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-2xs text-slate-700 whitespace-nowrap">
                        {log.phone || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-2xs text-slate-600 whitespace-nowrap">
                        {log.occurredAt || '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-3xs font-bold border ${mpBadgeCls}`}
                        >
                          {log.marketplace || '-'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isFailed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-3xs font-bold">
                            <AlertCircle className="w-3 h-3" />
                            <span>Failed</span>
                          </span>
                        ) : isOngoing ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-3xs font-bold">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Ongoing</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-3xs font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Delivered</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 max-w-[300px]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-2xs font-semibold text-slate-800 truncate">
                              {log.campaignName}
                            </div>
                            <div className="text-3xs text-slate-500 truncate" title={log.preview}>
                              {log.preview || '-'}
                            </div>
                          </div>
                          {log.preview && (
                            <button
                              type="button"
                              onClick={() => setPreviewLogModal(log)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-[#127a60] text-3xs font-semibold shrink-0 transition"
                              title="Lihat teks copywriting lengkap"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Lihat</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Preview Template Copywriting dari Riwayat */}
      {previewLogModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewLogModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h4 className="text-xs font-bold text-slate-900">
                  Template Copywriting Terkirim
                </h4>
                <p className="text-3xs text-slate-500">
                  {previewLogModal.nama} ({previewLogModal.phone}) · {previewLogModal.marketplace} ·{' '}
                  {previewLogModal.occurredAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewLogModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="text-2xs font-bold text-slate-700">
                Campaign / Template: <span className="text-[#127a60]">{previewLogModal.campaignName}</span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#EFEAE2] border border-slate-200/80">
                <div className="bg-[#D9FDD3] rounded-xl p-3 text-xs text-slate-900 whitespace-pre-wrap leading-relaxed border border-emerald-200/60">
                  {previewLogModal.preview}
                </div>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(previewLogModal.preview);
                  setTemplateFeedback('Teks copywriting disalin ke clipboard!');
                  setTimeout(() => setTemplateFeedback(null), 2500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-2xs font-semibold"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Teks</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessageTemplate(previewLogModal.preview);
                  setPreviewLogModal(null);
                  setTemplateFeedback('Teks copywriting dimuat ke editor broadcast!');
                  setTimeout(() => setTemplateFeedback(null), 2500);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#127a60] hover:bg-[#0D5C48] text-white text-2xs font-bold"
              >
                <span>Gunakan di Editor</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
