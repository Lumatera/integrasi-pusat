'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  MessageSquare,
  Search,
  RefreshCw,
  Copy,
  Check,
  Database,
  Sparkles,
  UserCheck,
  Clock,
  ArrowLeft,
  AlertCircle,
  Send,
  ChevronLeft,
  ChevronRight,
  X,
  QrCode,
  Wifi,
  WifiOff,
  LogOut,
  Smartphone,
  Image as ImageIcon,
  Paperclip,
  Mic,
  Square,
  BarChart2,
  FileText,
  Download,
  Film,
  Plus,
  Trash2,
  Maximize2,
  Bell,
  BellOff,
  Smile,
  Tag,
} from 'lucide-react';
import { LiveChatIntent, LiveChatQueueItem } from '../types';
import { formatCurrencyIDR, formatNumber } from '../utils/formatters';

interface LiveChatsModuleProps {
  initialIntent?: LiveChatIntent | null;
  onClearIntent?: () => void;
}

interface WahaSessionState {
  status: string;
  me: { id?: string; pushName?: string } | null;
  qrDataUrl: string | null;
}

interface WahaChatItem {
  chatId: string;
  waId: string;
  isGroup: boolean;
  name: string;
  lastMessage: string;
  updatedAt: number;
  unreadCount: number;
  lastFromMe?: boolean;
  needsReply?: boolean;
}

interface WahaPoll {
  name: string;
  options: string[];
  multipleAnswers?: boolean;
}

interface WahaLabel {
  id: string;
  name: string;
  colorHex: string;
}

interface WahaMessage {
  id: string;
  direction: 'in' | 'out';
  createdAt: string;
  timestamp: number;
  body: string;
  senderName?: string | null;
  participant?: string | null;
  hasMedia?: boolean;
  mediaUrl?: string | null;
  mediaType?: 'image' | 'video' | 'audio' | 'document' | 'sticker' | null;
  mimetype?: string | null;
  filename?: string | null;
  isPtt?: boolean;
  poll?: WahaPoll | null;
}

interface PendingAttachment {
  kind: 'image' | 'video' | 'file' | 'voice';
  filename: string;
  mimetype: string;
  sizeBytes: number;
  dataBase64: string;
  previewUrl?: string;
}

interface MasterDbProfile {
  ['Nama Customer']?: string;
  ['Provinsi']?: string;
  ['Total Order']?: number;
  ['Total Qty']?: number;
  ['Total Belanja Rp']?: number;
  ['Produk Favorit']?: string;
  ['Sumber Marketplace']?: string;
  ['Tahun Aktif']?: string;
  ['Terakhir Belanja']?: string;
}

type ChatFilter = 'ALL' | 'PERSONAL' | 'UNREAD' | 'GROUP';

const MAX_UPLOAD_BYTES = 3.2 * 1024 * 1024; // Safe under Vercel 4.5MB JSON/base64 limit

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: 'CS & Ramah',
    emojis: ['🙏', '😊', '🥰', '🫶🏻', '✨', '👋', '👍', '❤️', '🔥', '🎉', '💐', '🤩'],
  },
  {
    label: 'Ekspresi',
    emojis: ['😄', '😁', '😂', '🥹', '😍', '😘', '🤗', '😉', '😌', '😭', '😅', '🙏🏻'],
  },
  {
    label: 'Promo & Order',
    emojis: ['🛍️', '🎁', '📦', '🚚', '💳', '✅', '⭐', '💯', '⚡', '💥', '🏷️', '📌'],
  },
  {
    label: 'Parfum & Gestur',
    emojis: ['🧴', '🌸', '🌿', '💫', '👑', '💎', '👌', '🤝', '💪', '🙌', '👉', '👇'],
  },
];

const MEMBER_NAME_COLORS = [
  'text-emerald-700',
  'text-blue-700',
  'text-purple-700',
  'text-amber-700',
  'text-rose-700',
  'text-teal-700',
  'text-indigo-700',
  'text-orange-700',
];

function getMemberColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return MEMBER_NAME_COLORS[Math.abs(hash) % MEMBER_NAME_COLORS.length];
}

function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    // Ignore autoplay restriction before user interaction
  }
}

const ChatAvatar: React.FC<{ chatId: string; name: string; waId: string; sizeClass?: string }> = ({
  chatId,
  name,
  waId,
  sizeClass = 'w-10 h-10',
}) => {
  const [imgFailed, setImgFailed] = useState<boolean>(false);
  const [prevChatId, setPrevChatId] = useState<string>(chatId);
  if (prevChatId !== chatId) {
    setPrevChatId(chatId);
    setImgFailed(false);
  }

  if (imgFailed || !chatId) {
    return (
      <div
        className={`${sizeClass} rounded-xl bg-[#00a86b] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs`}
      >
        {getInitials(name, waId)}
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-[#00a86b] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs overflow-hidden relative`}
    >
      <span>{getInitials(name, waId)}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/waha/media?avatarChatId=${encodeURIComponent(chatId)}`}
        alt={name}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="absolute inset-0 w-full h-full object-cover"
      />
    </div>
  );
};

function getInitials(name: string, waId: string): string {
  const clean = (name || '').replace(/[^a-zA-Z0-9\s]/g, '').trim();
  if (!clean) return (waId || 'WA').slice(-2);
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatTimeWIB(val: number | string): string {
  if (!val) return '';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(blob);
  });
}

function withDownloadParam(url: string): string {
  if (!url) return '';
  return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
}

export const LiveChatsModule: React.FC<LiveChatsModuleProps> = ({
  initialIntent,
  onClearIntent,
}) => {
  // WAHA Session / QR state
  const [session, setSession] = useState<WahaSessionState>({
    status: 'LOADING',
    me: null,
    qrDataUrl: null,
  });
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [isSessionActionLoading, setIsSessionActionLoading] = useState<boolean>(false);

  // Chat list state
  const [chats, setChats] = useState<WahaChatItem[]>([]);
  const [chatFilter, setChatFilter] = useState<ChatFilter>('PERSONAL');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedQ, setDebouncedQ] = useState<string>('');
  const [isLoadingList, setIsLoadingList] = useState<boolean>(false);
  const [listError, setListError] = useState<string | null>(null);

  // Active conversation state
  const [selectedChat, setSelectedChat] = useState<WahaChatItem | null>(null);
  const [messages, setMessages] = useState<WahaMessage[]>([]);
  const [chatLabels, setChatLabels] = useState<WahaLabel[]>([]);
  const [masterProfile, setMasterProfile] = useState<MasterDbProfile | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);
  const [copiedPhone, setCopiedPhone] = useState<boolean>(false);

  // WA Business Labels state
  const [allLabels, setAllLabels] = useState<WahaLabel[]>([]);
  const [selectedLabelFilter, setSelectedLabelFilter] = useState<string>('');
  const [labelFilterChats, setLabelFilterChats] = useState<WahaChatItem[] | null>(null);
  const [isLoadingLabelChats, setIsLoadingLabelChats] = useState<boolean>(false);
  const [showLabelEditor, setShowLabelEditor] = useState<boolean>(false);
  const [isSavingLabels, setIsSavingLabels] = useState<boolean>(false);

  // Notifications state (Sound + Browser Desktop Notification + Tab Badge)
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dbs_livechat_notif') !== 'off';
    } catch {
      return true;
    }
  });
  const lastKnownChatTsRef = useRef<Map<string, number>>(new Map());
  const hasSeededChatsRef = useRef<boolean>(false);

  // Emoji picker state
  const [showEmojiPicker, setShowEmojiPicker] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Lightbox image preview
  const [lightboxImage, setLightboxImage] = useState<{ url: string; filename?: string } | null>(
    null
  );

  // Composer & Broadcast Queue state
  const [draftText, setDraftText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [sendFeedback, setSendFeedback] = useState<{
    tone: 'emerald' | 'rose';
    text: string;
  } | null>(null);
  const [broadcastQueue, setBroadcastQueue] = useState<LiveChatQueueItem[]>([]);
  const [queueIdx, setQueueIdx] = useState<number>(0);

  // Media attachment state
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  // Poll composer state
  const [showPollComposer, setShowPollComposer] = useState<boolean>(false);
  const [pollQuestion, setPollQuestion] = useState<string>('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollMultiAnswer, setPollMultiAnswer] = useState<boolean>(false);

  // Voice Note recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelRecordingRef = useRef<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Cleanup preview object URL when attachment changes
  useEffect(() => {
    return () => {
      if (pendingAttachment?.previewUrl) {
        URL.revokeObjectURL(pendingAttachment.previewUrl);
      }
    };
  }, [pendingAttachment]);

  // Poll WAHA session status (every 4s while waiting for QR scan)
  const fetchSession = useCallback(async () => {
    try {
      const res = await fetch('/api/waha/session');
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSessionError(json.error || `HTTP ${res.status}`);
        return;
      }
      setSessionError(null);
      setSession({
        status: json.status || 'STOPPED',
        me: json.me || null,
        qrDataUrl: json.qrDataUrl || null,
      });
    } catch (err: unknown) {
      setSessionError(err instanceof Error ? err.message : 'Gagal cek status WA Tri');
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchSession();
    });
    return () => {
      active = false;
    };
  }, [fetchSession]);

  useEffect(() => {
    if (session.status === 'WORKING') return;
    const interval = setInterval(fetchSession, 4000);
    return () => clearInterval(interval);
  }, [session.status, fetchSession]);

  const handleSessionAction = async (action: 'start' | 'restart' | 'logout') => {
    setIsSessionActionLoading(true);
    try {
      const res = await fetch(`/api/waha/session?action=${action}`, { method: 'POST' });
      const json = await res.json();
      if (json.ok) {
        setSession({
          status: json.status || 'STARTING',
          me: json.me || null,
          qrDataUrl: json.qrDataUrl || null,
        });
        if (action === 'logout') {
          setChats([]);
          setSelectedChat(null);
          setMessages([]);
        }
      }
    } finally {
      setIsSessionActionLoading(false);
    }
  };

  // Fetch chats when connected
  const fetchChats = useCallback(
    async (silent = false) => {
      if (session.status !== 'WORKING') return;
      if (!silent) setIsLoadingList(true);
      setListError(null);
      try {
        const qs = new URLSearchParams();
        qs.set('limit', '100');
        if (debouncedQ) qs.set('q', debouncedQ);
        const res = await fetch(`/api/waha/chats?${qs.toString()}`);
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        const nextList: WahaChatItem[] = Array.isArray(json.list) ? json.list : [];
        setChats(nextList);

        // Detect new incoming messages (PC or Group) for sound & browser notification
        if (hasSeededChatsRef.current && notifEnabled) {
          const newlyArrived: WahaChatItem[] = [];
          for (const item of nextList) {
            const prevTs = lastKnownChatTsRef.current.get(item.chatId) || 0;
            if (item.updatedAt > prevTs && item.needsReply) {
              newlyArrived.push(item);
            }
          }
          if (newlyArrived.length > 0) {
            playNotificationChime();
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              const first = newlyArrived[0];
              try {
                new Notification(
                  first.isGroup ? `Grup: ${first.name}` : `Pesan baru: ${first.name}`,
                  {
                    body: first.lastMessage || 'Pesan masuk baru di WA Business Tri',
                    tag: first.chatId,
                  }
                );
              } catch {
                // Ignore browser notification errors
              }
            }
          }
        }
        for (const item of nextList) {
          const prevTs = lastKnownChatTsRef.current.get(item.chatId) || 0;
          if (item.updatedAt > prevTs) {
            lastKnownChatTsRef.current.set(item.chatId, item.updatedAt);
          }
        }
        hasSeededChatsRef.current = true;
      } catch (err: unknown) {
        setListError(err instanceof Error ? err.message : 'Gagal memuat daftar chat');
      } finally {
        if (!silent) setIsLoadingList(false);
      }
    },
    [session.status, debouncedQ, notifEnabled]
  );

  // Fetch WA Business labels once connected
  useEffect(() => {
    if (session.status !== 'WORKING') return;
    fetch('/api/waha/labels')
      .then((r) => r.json())
      .then((json) => {
        if (json.ok && Array.isArray(json.labels)) {
          setAllLabels(json.labels);
        }
      })
      .catch(() => null);
  }, [session.status]);

  const [prevLabelFilter, setPrevLabelFilter] = useState(selectedLabelFilter);
  if (prevLabelFilter !== selectedLabelFilter) {
    setPrevLabelFilter(selectedLabelFilter);
    if (!selectedLabelFilter) {
      setLabelFilterChats(null);
      setIsLoadingLabelChats(false);
    } else {
      setIsLoadingLabelChats(true);
    }
  }

  // Fetch chats belonging to selected WA Business label filter (resolved full overviews)
  useEffect(() => {
    if (!selectedLabelFilter) return;
    let cancelled = false;
    fetch(`/api/waha/labels?labelId=${encodeURIComponent(selectedLabelFilter)}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.ok && Array.isArray(json.chats)) {
          setLabelFilterChats(json.chats);
        } else {
          setLabelFilterChats([]);
        }
      })
      .catch(() => {
        if (!cancelled) setLabelFilterChats([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLabelChats(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedLabelFilter]);

  const handleToggleNotif = async () => {
    const next = !notifEnabled;
    setNotifEnabled(next);
    try {
      localStorage.setItem('dbs_livechat_notif', next ? 'on' : 'off');
    } catch {
      // ignore
    }
    if (next) {
      playNotificationChime();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await Notification.requestPermission().catch(() => null);
      }
    }
  };

  const handleToggleChatLabel = async (label: WahaLabel) => {
    if (!selectedChat || isSavingLabels) return;
    const exists = chatLabels.some((l) => l.id === label.id);
    const nextLabels = exists
      ? chatLabels.filter((l) => l.id !== label.id)
      : [...chatLabels, label];

    setIsSavingLabels(true);
    try {
      const res = await fetch('/api/waha/labels', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: selectedChat.chatId,
          labelIds: nextLabels.map((l) => l.id),
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setChatLabels(nextLabels);
      } else {
        setSendFeedback({
          tone: 'rose',
          text: json.error || 'Gagal memperbarui label WA Business',
        });
      }
    } catch {
      setSendFeedback({ tone: 'rose', text: 'Gagal terhubung ke server label WA Tri' });
    } finally {
      setIsSavingLabels(false);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraftText((prev) => prev + emoji);
      return;
    }
    const start = el.selectionStart ?? draftText.length;
    const end = el.selectionEnd ?? draftText.length;
    const next = draftText.slice(0, start) + emoji + draftText.slice(end);
    setDraftText(next);
    setTimeout(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  useEffect(() => {
    if (session.status !== 'WORKING') return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchChats(false);
    });
    const interval = setInterval(() => fetchChats(true), 8000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [session.status, fetchChats]);

  const openChat = useCallback(
    async (chat: WahaChatItem, prefillDraft?: string, silent = false) => {
      if (!silent) {
        setSelectedChat(chat);
        setIsLoadingDetail(true);
        setSendFeedback(null);
        setMessages([]);
        setChatLabels([]);
        setMasterProfile(null);
        setPendingAttachment(null);
        setShowPollComposer(false);
        setShowLabelEditor(false);
        setShowEmojiPicker(false);
      }
      if (prefillDraft !== undefined) {
        setDraftText(prefillDraft);
      }

      try {
        const qs = new URLSearchParams();
        qs.set('chatId', chat.chatId);
        if (chat.waId) qs.set('waId', chat.waId);
        const res = await fetch(`/api/waha/messages?${qs.toString()}`);
        const json = await res.json();
        if (res.ok && json.ok) {
          setMessages(Array.isArray(json.messages) ? json.messages : []);
          if (Array.isArray(json.chatLabels)) {
            setChatLabels(json.chatLabels);
          }
          if (!silent || !masterProfile) {
            setMasterProfile(json.masterProfile || null);
          }
          if (!silent) {
            setTimeout(() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 80);
          }
        }
      } finally {
        if (!silent) setIsLoadingDetail(false);
      }
    },
    [masterProfile]
  );

  // Auto-refresh active chat every 6s when connected
  useEffect(() => {
    if (session.status !== 'WORKING' || !selectedChat) return;
    const interval = setInterval(() => {
      openChat(selectedChat, undefined, true);
    }, 6000);
    return () => clearInterval(interval);
  }, [session.status, selectedChat, openChat]);

  // Handle incoming intent from Master Database or Broadcast Center
  useEffect(() => {
    if (!initialIntent) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (initialIntent.queue && initialIntent.queue.length > 0) {
        setBroadcastQueue(initialIntent.queue);
        setQueueIdx(initialIntent.queueIndex || 0);
      } else {
        setBroadcastQueue([]);
        setQueueIdx(0);
      }
      const cleanWa = initialIntent.waId.replace(/[^0-9]/g, '');
      openChat(
        {
          chatId: `${cleanWa}@c.us`,
          waId: cleanWa,
          isGroup: false,
          name: initialIntent.name,
          lastMessage: '',
          updatedAt: Date.now(),
          unreadCount: 0,
        },
        initialIntent.draftMessage
      );
      onClearIntent?.();
    });
    return () => {
      active = false;
    };
  }, [initialIntent, openChat, onClearIntent]);

  const handleStepQueue = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= broadcastQueue.length) return;
    const item = broadcastQueue[nextIdx];
    const cleanWa = item.waId.replace(/[^0-9]/g, '');
    setQueueIdx(nextIdx);
    openChat(
      {
        chatId: `${cleanWa}@c.us`,
        waId: cleanWa,
        isGroup: false,
        name: item.name,
        lastMessage: '',
        updatedAt: Date.now(),
        unreadCount: 0,
      },
      item.draftMessage
    );
  };

  // --- File Selection (Image / Video / Document) ---
  const handleSelectFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'media' | 'file'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      setSendFeedback({
        tone: 'rose',
        text: `Ukuran file ${formatBytes(file.size)} terlalu besar. Maksimal 3,2 MB agar bisa dikirim lewat Live Chat.`,
      });
      return;
    }

    try {
      const dataBase64 = await blobToBase64(file);
      const mime = file.type || 'application/octet-stream';
      let kind: PendingAttachment['kind'] = 'file';
      if (mode === 'media') {
        if (mime.startsWith('image/')) kind = 'image';
        else if (mime.startsWith('video/')) kind = 'video';
        else if (mime.startsWith('audio/')) kind = 'voice';
        else kind = 'file';
      } else if (mime.startsWith('audio/')) {
        kind = 'voice';
      }

      const previewUrl =
        kind === 'image' || kind === 'video' || kind === 'voice'
          ? URL.createObjectURL(file)
          : undefined;

      setPendingAttachment({
        kind,
        filename: file.name,
        mimetype: mime,
        sizeBytes: file.size,
        dataBase64,
        previewUrl,
      });
      setShowPollComposer(false);
      setSendFeedback(null);
    } catch (err: unknown) {
      setSendFeedback({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal membaca file lampiran',
      });
    }
  };

  // --- Voice Note Recording ---
  const stopRecordingTimer = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  };

  const handleStartRecording = async () => {
    if (!selectedChat || isRecording || isSending) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setSendFeedback({
        tone: 'rose',
        text: 'Browser tidak mendukung rekam mic. Kamu bisa upload file audio lewat tombol lampiran.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/ogg; codecs=opus')
        ? 'audio/ogg; codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm; codecs=opus')
        ? 'audio/webm; codecs=opus'
        : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        stopRecordingTimer();
        setIsRecording(false);
        setRecordingSec(0);

        if (cancelRecordingRef.current || audioChunksRef.current.length === 0) {
          return;
        }

        const blob = new Blob(audioChunksRef.current, { type: preferredMime });
        if (blob.size > MAX_UPLOAD_BYTES) {
          setSendFeedback({
            tone: 'rose',
            text: 'Rekaman suara melebihi 3,2 MB. Coba rekam lebih singkat ya.',
          });
          return;
        }

        const ext = preferredMime.includes('ogg') ? 'ogg' : 'webm';
        const dataBase64 = await blobToBase64(blob);
        const previewUrl = URL.createObjectURL(blob);

        // Send voice note immediately
        await sendVoiceNotePayload({
          kind: 'voice',
          filename: `voice-note-${Date.now()}.${ext}`,
          mimetype: preferredMime,
          sizeBytes: blob.size,
          dataBase64,
          previewUrl,
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      setShowPollComposer(false);
      setSendFeedback(null);

      recordTimerRef.current = setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setSendFeedback({
        tone: 'rose',
        text: 'Izin mikrofon ditolak browser. Aktifkan izin mic di ikon gembok address bar.',
      });
    }
  };

  const handleStopRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopRecordingTimer();
      setIsRecording(false);
      setRecordingSec(0);
    }
  };

  const sendVoiceNotePayload = async (att: PendingAttachment) => {
    if (!selectedChat) return;
    setIsSending(true);
    setSendFeedback(null);
    try {
      const res = await fetch('/api/waha/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'voice',
          chatId: selectedChat.chatId,
          waId: selectedChat.waId,
          file: {
            mimetype: att.mimetype,
            filename: att.filename,
            data: att.dataBase64,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSendFeedback({
          tone: 'rose',
          text: json.error || `Gagal mengirim voice note (HTTP ${res.status})`,
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `sent-vn-${Date.now()}`,
          direction: 'out',
          createdAt: new Date().toISOString(),
          timestamp: Date.now(),
          body: '',
          hasMedia: true,
          mediaType: 'audio',
          mediaUrl: att.previewUrl || null,
          mimetype: att.mimetype,
          filename: att.filename,
          isPtt: true,
        },
      ]);
      setSendFeedback({ tone: 'emerald', text: 'Voice note terkirim via WA Business Tri!' });
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        openChat(selectedChat, undefined, true);
      }, 800);
    } catch (err: unknown) {
      setSendFeedback({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal mengirim voice note',
      });
    } finally {
      setIsSending(false);
    }
  };

  // --- Send Poll ---
  const handleSendPoll = async () => {
    if (!selectedChat || isSending) return;
    const cleanQ = pollQuestion.trim();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ || cleanOpts.length < 2) {
      setSendFeedback({
        tone: 'rose',
        text: 'Isi pertanyaan polling dan minimal 2 pilihan jawaban.',
      });
      return;
    }

    setIsSending(true);
    setSendFeedback(null);
    try {
      const res = await fetch('/api/waha/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'poll',
          chatId: selectedChat.chatId,
          waId: selectedChat.waId,
          poll: {
            name: cleanQ,
            options: cleanOpts,
            multipleAnswers: pollMultiAnswer,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSendFeedback({
          tone: 'rose',
          text: json.error || `Gagal mengirim polling (HTTP ${res.status})`,
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `sent-poll-${Date.now()}`,
          direction: 'out',
          createdAt: new Date().toISOString(),
          timestamp: Date.now(),
          body: '',
          poll: {
            name: cleanQ,
            options: cleanOpts,
            multipleAnswers: pollMultiAnswer,
          },
        },
      ]);
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollMultiAnswer(false);
      setShowPollComposer(false);
      setSendFeedback({ tone: 'emerald', text: 'Polling terkirim via WA Business Tri!' });
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    } catch (err: unknown) {
      setSendFeedback({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal mengirim polling',
      });
    } finally {
      setIsSending(false);
    }
  };

  // --- Send Text or Pending Attachment ---
  const handleSendMessage = async () => {
    if (!selectedChat || isSending) return;
    if (!draftText.trim() && !pendingAttachment) return;

    if (session.status !== 'WORKING') {
      setSendFeedback({
        tone: 'rose',
        text: 'Scan QR WhatsApp Business Tri terlebih dahulu sebelum mengirim pesan.',
      });
      return;
    }

    setIsSending(true);
    setSendFeedback(null);
    const bodyToSend = draftText.trim();
    const att = pendingAttachment;

    try {
      const reqPayload = att
        ? {
            type: att.kind,
            chatId: selectedChat.chatId,
            waId: selectedChat.waId,
            caption: bodyToSend,
            file: {
              mimetype: att.mimetype,
              filename: att.filename,
              data: att.dataBase64,
            },
          }
        : {
            type: 'text',
            chatId: selectedChat.chatId,
            waId: selectedChat.waId,
            text: bodyToSend,
          };

      const res = await fetch('/api/waha/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqPayload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSendFeedback({
          tone: 'rose',
          text: json.error || `Gagal mengirim pesan (HTTP ${res.status})`,
        });
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `sent-${Date.now()}`,
          direction: 'out',
          createdAt: new Date().toISOString(),
          timestamp: Date.now(),
          body: bodyToSend,
          hasMedia: Boolean(att),
          mediaType: att
            ? att.kind === 'file'
              ? 'document'
              : att.kind === 'voice'
              ? 'audio'
              : att.kind
            : null,
          mediaUrl: att?.previewUrl || null,
          mimetype: att?.mimetype || null,
          filename: att?.filename || null,
        },
      ]);
      setDraftText('');
      setPendingAttachment(null);
      setSendFeedback({
        tone: 'emerald',
        text: att
          ? `${
              att.kind === 'image'
                ? 'Foto'
                : att.kind === 'video'
                ? 'Video'
                : att.kind === 'voice'
                ? 'Voice note'
                : 'Dokumen'
            } terkirim via WhatsApp Business Tri!`
          : 'Terkirim via WhatsApp Business Tri!',
      });
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } catch (err: unknown) {
      setSendFeedback({
        tone: 'rose',
        text: err instanceof Error ? err.message : 'Gagal menghubungi server WA Tri',
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 1500);
  };

  const unreadOrPendingCount = chats.filter(
    (c) => c.unreadCount > 0 || Boolean(c.needsReply)
  ).length;

  // Update browser tab title with live unanswered count
  useEffect(() => {
    const baseTitle = 'Scentplus DBS CRM — Live Chat';
    document.title =
      unreadOrPendingCount > 0 ? `(${unreadOrPendingCount}) ${baseTitle}` : baseTitle;
    return () => {
      document.title = baseTitle;
    };
  }, [unreadOrPendingCount]);

  const sourceChats = selectedLabelFilter ? (labelFilterChats || []) : chats;
  const visibleChats = sourceChats.filter((c) => {
    if (selectedLabelFilter && debouncedQ) {
      const q = debouncedQ.toLowerCase();
      const match =
        (c.name || '').toLowerCase().includes(q) ||
        (c.waId || '').toLowerCase().includes(q) ||
        (c.lastMessage || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    if (chatFilter === 'PERSONAL') return !c.isGroup;
    if (chatFilter === 'GROUP') return c.isGroup;
    if (chatFilter === 'UNREAD') return c.unreadCount > 0 || Boolean(c.needsReply);
    return true;
  });

  // --- QR SCAN / CONNECTION SCREEN WHEN NOT CONNECTED ---
  if (session.status !== 'WORKING') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 sm:p-10 flex flex-col items-center justify-center min-h-[560px] text-center">
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#127a60] flex items-center justify-center mb-4">
          <QrCode className="w-6 h-6" />
        </div>

        <h2 className="text-lg font-bold text-slate-900">
          Hubungkan WhatsApp Business Tri
        </h2>
        <p className="text-xs text-slate-500 max-w-md mt-1">
          Scan QR Code di bawah ini dari HP WhatsApp Business Tri agar semua chat &amp;
          broadcast bisa langsung dijalankan dari laptop lewat Dashboard ini (100% gratis).
        </p>

        {sessionError && (
          <div className="mt-4 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{sessionError}</span>
          </div>
        )}

        <div className="mt-6 p-4 rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/30 flex flex-col items-center justify-center min-w-[260px] min-h-[260px]">
          {session.qrDataUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={session.qrDataUrl}
                alt="QR Code WhatsApp Business Tri"
                className="w-60 h-60 rounded-xl shadow-sm bg-white p-2"
              />
            </>
          ) : session.status === 'FAILED' || session.status === 'STOPPED' ? (
            <div className="flex flex-col items-center gap-2.5 px-4 text-xs text-slate-600 max-w-[240px]">
              <AlertCircle className="w-7 h-7 text-amber-500" />
              <span className="font-semibold text-slate-800">
                Sesi WA Sebelumnya Terputus ({session.status})
              </span>
              <span className="text-2xs text-slate-500 leading-relaxed">
                Klik tombol <strong>Reset &amp; Buat QR Baru</strong> di bawah untuk membersihkan sesi lama dan memunculkan QR Code baru.
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-xs text-slate-500">
              <RefreshCw className="w-6 h-6 animate-spin text-[#127a60]" />
              <span>
                {session.status === 'LOADING'
                  ? 'Memeriksa server WA Tri...'
                  : `Status: ${session.status} — Menyiapkan QR Code...`}
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 max-w-sm text-left bg-slate-50 rounded-xl border border-slate-200/80 p-3.5 space-y-1.5 text-2xs text-slate-600">
          <div className="font-bold text-slate-800 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-[#127a60]" />
            <span>Cara Scan dari HP Tri:</span>
          </div>
          <p>1. Buka aplikasi <strong>WhatsApp Business</strong> di HP Tri.</p>
          <p>2. Ketuk menu titik tiga (⋮) → <strong>Perangkat Tertaut (Linked Devices)</strong>.</p>
          <p>3. Ketuk <strong>Tautkan Perangkat</strong> lalu arahkan kamera ke QR di atas.</p>
          <p className="text-emerald-700 font-medium pt-1">
            Halaman ini otomatis masuk ke Live Chat begitu QR berhasil di-scan!
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={fetchSession}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#127a60]" />
            <span>Refresh QR</span>
          </button>
          <button
            type="button"
            disabled={isSessionActionLoading}
            onClick={() => handleSessionAction('restart')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition disabled:opacity-50"
          >
            <span>Restart Sesi WA</span>
          </button>
          <button
            type="button"
            disabled={isSessionActionLoading}
            onClick={() => handleSessionAction('logout')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition disabled:opacity-50"
          >
            <span>{isSessionActionLoading ? 'Memproses...' : 'Reset & Buat QR Baru'}</span>
          </button>
        </div>
      </div>
    );
  }

  // --- CONNECTED TWO-PANE LIVE INBOX (WA BUSINESS TRI) ---
  return (
    <>
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden flex h-[calc(100vh-110px)] min-h-[580px]">
        {/* Hidden File Inputs */}
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
          onChange={(e) => handleSelectFile(e, 'media')}
          className="hidden"
        />
        <input
          ref={docInputRef}
          type="file"
          accept="*/*"
          onChange={(e) => handleSelectFile(e, 'file')}
          className="hidden"
        />

        {/* LEFT PANE: Chat List */}
        <div
          className={`w-full md:w-[330px] lg:w-[360px] border-r border-slate-200/80 flex flex-col shrink-0 bg-white min-h-0 overflow-hidden ${
            selectedChat ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Connection Status Header */}
          <div className="px-3.5 py-2.5 bg-emerald-50/80 border-b border-emerald-200/70 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <div className="text-2xs font-bold text-emerald-900 truncate">
                  WA Business Tri Aktif
                </div>
                <div className="text-3xs text-emerald-700 font-mono truncate">
                  {session.me?.pushName || session.me?.id?.split('@')[0] || 'Terhubung'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleSessionAction('logout')}
              disabled={isSessionActionLoading}
              title="Putuskan koneksi / ganti nomor WA"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 text-3xs font-semibold transition shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Putuskan</span>
            </button>
          </div>

          {/* Search & Filter */}
          <div className="p-3 border-b border-slate-100 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-sm text-slate-900">Chats WA Tri</h2>
                <span className="text-3xs px-2 py-0.5 rounded-full bg-emerald-50 text-[#127a60] font-mono font-bold border border-emerald-200/80">
                  {formatNumber(visibleChats.length)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleToggleNotif}
                  title={
                    notifEnabled
                      ? 'Notifikasi suara & browser aktif (klik untuk matikan)'
                      : 'Aktifkan notifikasi suara & browser'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-3xs font-semibold transition ${
                    notifEnabled
                      ? 'bg-emerald-50 text-[#127a60] border-emerald-200 hover:bg-emerald-100'
                      : 'bg-slate-50 text-slate-400 border-slate-200 hover:text-slate-600'
                  }`}
                >
                  {notifEnabled ? (
                    <Bell className="w-3 h-3" />
                  ) : (
                    <BellOff className="w-3 h-3" />
                  )}
                  <span>{notifEnabled ? 'Notif ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fetchChats(false)}
                  disabled={isLoadingList}
                  title="Refresh chat WA Tri"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-[#127a60] hover:bg-emerald-50 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari nama atau nomor WA..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {(
                [
                  { key: 'PERSONAL', label: 'Personal' },
                  {
                    key: 'UNREAD',
                    label:
                      unreadOrPendingCount > 0
                        ? `Belum Dibalas (${unreadOrPendingCount})`
                        : 'Belum Dibalas',
                  },
                  { key: 'ALL', label: 'Semua' },
                  { key: 'GROUP', label: 'Grup' },
                ] as { key: ChatFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setChatFilter(f.key)}
                  className={`px-2.5 py-1 rounded-lg text-3xs font-semibold whitespace-nowrap transition border ${
                    chatFilter === f.key
                      ? 'bg-[#127a60] text-white border-[#127a60]'
                      : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {allLabels.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  value={selectedLabelFilter}
                  onChange={(e) => setSelectedLabelFilter(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 text-2xs rounded-lg border border-slate-200 bg-slate-50/70 text-slate-700 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                >
                  <option value="">Semua Label WA Business ({allLabels.length})</option>
                  {allLabels.map((lbl) => (
                    <option key={lbl.id} value={lbl.id}>
                      🏷️ {lbl.name}
                    </option>
                  ))}
                </select>
                {selectedLabelFilter && (
                  <button
                    type="button"
                    onClick={() => setSelectedLabelFilter('')}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Reset filter label"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Scrollable List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {listError && (
              <div className="p-3 text-xs text-rose-600 bg-rose-50 flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>{listError}</span>
              </div>
            )}

            {(isLoadingList && chats.length === 0) || (selectedLabelFilter && isLoadingLabelChats) ? (
              <div className="p-4 space-y-3">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 bg-slate-100 rounded w-2/3" />
                      <div className="h-2.5 bg-slate-100 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleChats.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Belum ada chat di filter ini. Pesan baru dari HP Tri akan muncul otomatis di sini.
              </div>
            ) : (
              visibleChats.map((c) => {
                const isSelected = selectedChat?.chatId === c.chatId;
                return (
                  <button
                    key={c.chatId}
                    type="button"
                    onClick={() => openChat(c, '')}
                    className={`w-full text-left p-3 flex items-start gap-3 transition ${
                      isSelected
                        ? 'bg-emerald-50/80 border-l-2 border-l-[#127a60]'
                        : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <ChatAvatar chatId={c.chatId} name={c.name} waId={c.waId} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-slate-900 truncate">
                          {c.name}
                        </span>
                        <span className="text-3xs text-slate-400 whitespace-nowrap shrink-0">
                          {formatTimeWIB(c.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-2xs text-slate-500 truncate">
                          {c.lastMessage || c.waId}
                        </span>
                        {c.unreadCount > 0 ? (
                          <span className="w-5 h-5 rounded-full bg-[#127a60] text-white text-3xs font-bold flex items-center justify-center shrink-0">
                            {c.unreadCount}
                          </span>
                        ) : c.needsReply ? (
                          <span
                            title="Pesan terakhir dari customer — belum dibalas"
                            className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-3xs font-bold shrink-0"
                          >
                            Balas
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT PANE: Conversation + Broadcast Queue + Media/Poll Composer */}
        <div
          className={`flex-1 flex flex-col bg-[#F8FAFC] min-w-0 min-h-0 overflow-hidden ${
            selectedChat ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-[#127a60] flex items-center justify-center mb-3">
                <MessageSquare className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                WhatsApp Business Tri Siap Digunakan!
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mt-1">
                Pilih chat di sebelah kiri untuk membalas teks, foto, video, dokumen, voice note,
                atau polling langsung dari laptop.
              </p>
            </div>
          ) : (
            <>
              {/* Broadcast Queue Strip */}
              {broadcastQueue.length > 0 && (
                <div className="px-4 py-2 bg-emerald-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-700 font-mono font-bold text-2xs">
                      Antrean Broadcast {queueIdx + 1} / {broadcastQueue.length}
                    </span>
                    <span className="text-emerald-100 text-2xs truncate max-w-[240px]">
                      Target: <strong>{broadcastQueue[queueIdx]?.name}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={queueIdx <= 0}
                      onClick={() => handleStepQueue(queueIdx - 1)}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-2xs font-semibold disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={queueIdx >= broadcastQueue.length - 1}
                      onClick={() => handleStepQueue(queueIdx + 1)}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-2xs font-semibold disabled:opacity-40"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setBroadcastQueue([])}
                      title="Tutup antrean broadcast"
                      className="p-1 rounded-lg hover:bg-emerald-800 text-emerald-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Conversation Header */}
              <div className="p-3.5 bg-white border-b border-slate-200/80 space-y-2 shrink-0 relative">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedChat(null)}
                      className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <ChatAvatar
                      chatId={selectedChat.chatId}
                      name={selectedChat.name}
                      waId={selectedChat.waId}
                    />
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-slate-900 truncate">
                        {selectedChat.name}
                      </h3>
                      <div className="flex items-center gap-2 text-2xs text-slate-500 font-mono">
                        <span>{selectedChat.isGroup ? 'Grup WhatsApp' : selectedChat.waId}</span>
                        {!selectedChat.isGroup && (
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(selectedChat.waId)}
                            className="text-slate-400 hover:text-[#127a60]"
                            title="Salin nomor WA"
                          >
                            {copiedPhone ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {allLabels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowLabelEditor((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition ${
                          showLabelEditor
                            ? 'bg-[#127a60] text-white border-[#127a60]'
                            : 'bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-[#127a60] border-slate-200'
                        }`}
                        title="Atur Label WA Business"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Label</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openChat(selectedChat, undefined, false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDetail ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline">Muat Ulang</span>
                    </button>
                  </div>
                </div>

                {/* Active Chat WA Business Labels Row */}
                {chatLabels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {chatLabels.map((lbl) => (
                      <span
                        key={lbl.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-3xs font-semibold border bg-slate-50 text-slate-800 border-slate-200"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: lbl.colorHex }}
                        />
                        <span>{lbl.name}</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Label Editor Popover */}
                {showLabelEditor && allLabels.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between text-2xs font-bold text-slate-700">
                      <span>Pilih Label WA Business untuk chat ini:</span>
                      <button
                        type="button"
                        onClick={() => setShowLabelEditor(false)}
                        className="text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                      {allLabels.map((lbl) => {
                        const active = chatLabels.some((c) => c.id === lbl.id);
                        return (
                          <button
                            key={lbl.id}
                            type="button"
                            disabled={isSavingLabels}
                            onClick={() => handleToggleChatLabel(lbl)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-2xs font-semibold border transition ${
                              active
                                ? 'bg-[#127a60] text-white border-[#127a60]'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: active ? '#fff' : lbl.colorHex }}
                            />
                            <span>{lbl.name}</span>
                            {active && <Check className="w-3 h-3" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Cross-Channel Intelligence Banner (NocoDB 252K) */}
              {masterProfile && (
                <div className="px-4 py-2 bg-amber-50/90 border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 text-amber-900">
                    <Database className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-bold">Customer Profiling:</span>
                    <span>
                      <strong>{masterProfile['Sumber Marketplace'] || 'Marketplace'}</strong> ·{' '}
                      {masterProfile['Total Order'] || 1}x order ·{' '}
                      <strong>{formatCurrencyIDR(masterProfile['Total Belanja Rp'])}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-2xs text-amber-800">
                    {masterProfile['Produk Favorit'] && (
                      <span className="px-2 py-0.5 rounded-md bg-white/80 border border-amber-200 font-semibold inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-600" />
                        {masterProfile['Produk Favorit']}
                      </span>
                    )}
                    {masterProfile['Provinsi'] && (
                      <span className="px-2 py-0.5 rounded-md bg-white/80 border border-amber-200 font-medium">
                        {masterProfile['Provinsi']}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Chat Bubbles */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#EFEAE2]/50 min-h-0">
                {isLoadingDetail ? (
                  <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-[#127a60]" />
                    <span>Memuat percakapan WA Tri...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-center py-10 px-4">
                    <div className="text-xs font-semibold text-slate-600">
                      Belum ada riwayat chat dengan kontak ini di WA Tri.
                    </div>
                    <p className="text-2xs text-slate-400 mt-1">
                      Ketik pesan atau lampirkan media di bawah lalu klik <strong>Kirim</strong>.
                    </p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isOut = m.direction === 'out';
                    return (
                      <div
                        key={m.id}
                        className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs border space-y-2 ${
                            isOut
                              ? 'bg-[#D9FDD3] border-emerald-200/80 text-slate-900 rounded-tr-sm'
                              : 'bg-white border-slate-200/80 text-slate-800 rounded-tl-sm'
                          }`}
                        >
                          {/* Sender + Time */}
                          <div className="flex items-center justify-between gap-3 text-3xs">
                            <span
                              className={`font-bold inline-flex items-center gap-1 ${
                                isOut
                                  ? 'text-[#127a60]'
                                  : selectedChat.isGroup && m.senderName
                                  ? getMemberColor(m.senderName)
                                  : 'text-slate-600'
                              }`}
                            >
                              {isOut && <UserCheck className="w-3 h-3" />}
                              {isOut
                                ? 'WA Business Tri'
                                : selectedChat.isGroup
                                ? m.senderName || 'Anggota Grup'
                                : selectedChat.name}
                            </span>
                            <span className="text-slate-400 inline-flex items-center gap-0.5 whitespace-nowrap">
                              <Clock className="w-2.5 h-2.5" />
                              {formatTimeWIB(m.timestamp)}
                            </span>
                          </div>

                          {/* IMAGE / STICKER */}
                          {(m.mediaType === 'image' || m.mediaType === 'sticker') &&
                            m.mediaUrl && (
                              <div className="relative group">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxImage({
                                      url: m.mediaUrl || '',
                                      filename: m.filename || 'gambar.jpg',
                                    })
                                  }
                                  className="block overflow-hidden rounded-xl border border-black/10 bg-black/5 focus:outline-none"
                                  title="Klik untuk perbesar"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={m.mediaUrl}
                                    alt={m.filename || 'Gambar WhatsApp'}
                                    loading="lazy"
                                    className={`object-contain rounded-xl ${
                                      m.mediaType === 'sticker'
                                        ? 'w-32 h-32'
                                        : 'max-h-72 max-w-full'
                                    }`}
                                  />
                                </button>
                                <span className="pointer-events-none absolute top-2 right-2 p-1 rounded-lg bg-black/50 text-white opacity-0 group-hover:opacity-100 transition">
                                  <Maximize2 className="w-3.5 h-3.5" />
                                </span>
                              </div>
                            )}

                          {/* VIDEO */}
                          {m.mediaType === 'video' && m.mediaUrl && (
                            <div className="space-y-1">
                              <video
                                src={m.mediaUrl}
                                controls
                                preload="metadata"
                                className="rounded-xl max-h-72 max-w-full bg-black border border-black/10"
                              />
                              <a
                                href={withDownloadParam(m.mediaUrl)}
                                download={m.filename || 'video.mp4'}
                                className="inline-flex items-center gap-1 text-3xs text-[#127a60] hover:underline font-semibold"
                              >
                                <Download className="w-3 h-3" />
                                <span>Unduh Video</span>
                              </a>
                            </div>
                          )}

                          {/* VOICE NOTE / AUDIO */}
                          {m.mediaType === 'audio' && m.mediaUrl && (
                            <div className="flex items-center gap-2 bg-black/5 rounded-xl p-2 min-w-[230px]">
                              <div className="w-8 h-8 rounded-full bg-[#127a60] text-white flex items-center justify-center shrink-0">
                                <Mic className="w-4 h-4" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="text-3xs font-semibold text-slate-600 mb-1">
                                  {m.isPtt ? 'Voice Note' : m.filename || 'Audio'}
                                </div>
                                <audio
                                  src={m.mediaUrl}
                                  controls
                                  preload="metadata"
                                  className="w-full h-8"
                                />
                              </div>
                            </div>
                          )}

                          {/* DOCUMENT / FILE */}
                          {m.mediaType === 'document' && m.mediaUrl && (
                            <a
                              href={withDownloadParam(m.mediaUrl)}
                              download={m.filename || 'dokumen'}
                              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 hover:bg-black/10 transition border border-black/5 min-w-[210px]"
                            >
                              <div className="w-9 h-9 rounded-lg bg-[#127a60]/15 text-[#127a60] flex items-center justify-center shrink-0">
                                <FileText className="w-5 h-5" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="font-semibold text-xs text-slate-900 truncate">
                                  {m.filename || 'Dokumen Lampiran'}
                                </div>
                                <div className="text-3xs text-slate-500 truncate">
                                  {m.mimetype || 'Klik untuk mengunduh'}
                                </div>
                              </div>
                              <Download className="w-4 h-4 text-[#127a60] shrink-0" />
                            </a>
                          )}

                          {/* FALLBACK MEDIA (when WAHA couldn't cache old media file) */}
                          {m.hasMedia && !m.mediaUrl && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/5 text-2xs text-slate-600 italic">
                              <Paperclip className="w-3.5 h-3.5" />
                              <span>(Media / Lampiran lama — lihat di HP Tri)</span>
                            </div>
                          )}

                          {/* POLL */}
                          {m.poll && (
                            <div className="rounded-xl bg-black/5 border border-black/10 p-2.5 space-y-1.5 min-w-[220px]">
                              <div className="flex items-center gap-1.5 text-3xs font-bold uppercase tracking-wide text-[#127a60]">
                                <BarChart2 className="w-3.5 h-3.5" />
                                <span>
                                  Polling WA ·{' '}
                                  {m.poll.multipleAnswers ? 'Multi Pilihan' : '1 Pilihan'}
                                </span>
                              </div>
                              <div className="font-bold text-xs text-slate-900">
                                {m.poll.name}
                              </div>
                              <ul className="space-y-1 pt-0.5">
                                {m.poll.options.map((opt, idx) => (
                                  <li
                                    key={idx}
                                    className="px-2.5 py-1.5 rounded-lg bg-white/90 border border-slate-200/80 text-2xs text-slate-800 font-medium flex items-center gap-2"
                                  >
                                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#127a60]/50 shrink-0" />
                                    <span>{opt}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* TEXT / CAPTION */}
                          {m.body && (
                            <div className="whitespace-pre-wrap leading-relaxed break-words">
                              {m.body}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Bottom Composer Area */}
              <div className="p-3 bg-white border-t border-slate-200/80 space-y-2 shrink-0">
                {/* Send Feedback */}
                {sendFeedback && (
                  <div
                    className={`px-3 py-1.5 rounded-xl text-2xs border flex items-center justify-between gap-2 ${
                      sendFeedback.tone === 'emerald'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    <span>{sendFeedback.text}</span>
                    <button
                      type="button"
                      onClick={() => setSendFeedback(null)}
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Pending Attachment Preview Strip */}
                {pendingAttachment && (
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {pendingAttachment.kind === 'image' && pendingAttachment.previewUrl ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={pendingAttachment.previewUrl}
                            alt="Preview"
                            className="w-11 h-11 rounded-lg object-cover border border-emerald-200 shrink-0"
                          />
                        </>
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-[#127a60]/15 text-[#127a60] flex items-center justify-center shrink-0">
                          {pendingAttachment.kind === 'video' ? (
                            <Film className="w-5 h-5" />
                          ) : pendingAttachment.kind === 'voice' ? (
                            <Mic className="w-5 h-5" />
                          ) : (
                            <FileText className="w-5 h-5" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {pendingAttachment.filename}
                        </div>
                        <div className="text-3xs text-slate-500">
                          {pendingAttachment.kind.toUpperCase()} ·{' '}
                          {formatBytes(pendingAttachment.sizeBytes)} · Tambah caption di bawah
                          (opsional)
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingAttachment(null)}
                      className="p-1.5 rounded-lg hover:bg-rose-100 text-slate-500 hover:text-rose-700 shrink-0"
                      title="Batalkan lampiran"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Poll Creator Panel */}
                {showPollComposer && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <BarChart2 className="w-4 h-4 text-[#127a60]" />
                        <span>Buat Polling WhatsApp</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPollComposer(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      placeholder="Pertanyaan polling (contoh: Mau pilih varian parfum yang mana kak?)"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                    />

                    <div className="space-y-1.5">
                      {pollOptions.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                              const next = [...pollOptions];
                              next[idx] = e.target.value;
                              setPollOptions(next);
                            }}
                            placeholder={`Pilihan ${idx + 1}`}
                            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60]"
                          />
                          {pollOptions.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPollOptions(pollOptions.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              title="Hapus pilihan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-3">
                        {pollOptions.length < 6 && (
                          <button
                            type="button"
                            onClick={() => setPollOptions([...pollOptions, ''])}
                            className="inline-flex items-center gap-1 text-2xs font-semibold text-[#127a60] hover:underline"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Tambah Pilihan</span>
                          </button>
                        )}
                        <label className="inline-flex items-center gap-1.5 text-2xs text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pollMultiAnswer}
                            onChange={(e) => setPollMultiAnswer(e.target.checked)}
                            className="rounded border-slate-300 text-[#127a60] focus:ring-[#127a60]"
                          />
                          <span>Boleh pilih &gt; 1</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={isSending}
                        onClick={handleSendPoll}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSending ? 'Mengirim...' : 'Kirim Polling'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Voice Note Recording Strip OR Normal Composer */}
                {isRecording ? (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="w-3 h-3 rounded-full bg-rose-600 animate-pulse" />
                      <span className="text-xs font-bold text-rose-800">
                        Merekam Voice Note...
                      </span>
                      <span className="text-xs font-mono font-bold text-rose-700 bg-white px-2 py-0.5 rounded-md border border-rose-200">
                        {formatTimer(recordingSec)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleStopRecording(true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Batal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStopRecording(false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop &amp; Kirim VN</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Media Action Toolbar */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => mediaInputRef.current?.click()}
                        disabled={isSending}
                        title="Kirim Foto atau Video (maks 3,2 MB)"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-[#127a60] border border-slate-200/80 text-2xs font-semibold transition"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Foto / Video</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => docInputRef.current?.click()}
                        disabled={isSending}
                        title="Kirim File / Dokumen (PDF, Excel, Audio, dll)"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-[#127a60] border border-slate-200/80 text-2xs font-semibold transition"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>Dokumen</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowPollComposer((v) => !v);
                          setPendingAttachment(null);
                        }}
                        disabled={isSending}
                        title="Buat Polling WhatsApp"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-2xs font-semibold transition ${
                          showPollComposer
                            ? 'bg-[#127a60] text-white border-[#127a60]'
                            : 'bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-[#127a60] border-slate-200/80'
                        }`}
                      >
                        <BarChart2 className="w-3.5 h-3.5" />
                        <span>Polling</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowEmojiPicker((v) => !v);
                          setShowPollComposer(false);
                        }}
                        disabled={isSending}
                        title="Sisipkan Emoji"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-2xs font-semibold transition ${
                          showEmojiPicker
                            ? 'bg-[#127a60] text-white border-[#127a60]'
                            : 'bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-700 border-slate-200/80'
                        }`}
                      >
                        <Smile className="w-3.5 h-3.5" />
                        <span>Emoji</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStartRecording}
                        disabled={isSending}
                        title="Rekam Voice Note langsung dari mic laptop"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200/80 text-2xs font-semibold transition"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        <span>Voice Note</span>
                      </button>
                    </div>

                    {/* Emoji Picker Panel */}
                    {showEmojiPicker && (
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 max-h-44 overflow-y-auto">
                        {EMOJI_GROUPS.map((grp) => (
                          <div key={grp.label} className="space-y-1">
                            <div className="text-3xs font-bold uppercase tracking-wider text-slate-400">
                              {grp.label}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {grp.emojis.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => handleInsertEmoji(em)}
                                  className="w-8 h-8 rounded-lg hover:bg-white hover:shadow-2xs border border-transparent hover:border-slate-200 text-base flex items-center justify-center transition"
                                >
                                  {em}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Textarea + Send Button */}
                    <div className="flex items-end gap-2">
                      <textarea
                        ref={textareaRef}
                        rows={2}
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendMessage();
                          }
                        }}
                        placeholder={
                          pendingAttachment
                            ? 'Tambahkan caption untuk media ini (opsional), lalu Enter untuk kirim...'
                            : 'Tulis pesan (Enter untuk kirim, Shift+Enter untuk baris baru)...'
                        }
                        className="flex-1 p-2.5 text-xs rounded-xl border border-slate-200 bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#127a60]/20 focus:border-[#127a60] resize-none"
                      />
                      <button
                        type="button"
                        onClick={handleSendMessage}
                        disabled={isSending || (!draftText.trim() && !pendingAttachment)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#127a60] hover:bg-[#0D5C48] text-white text-xs font-semibold transition shadow-2xs disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSending ? 'Mengirim...' : 'Kirim'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Fullscreen Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 self-end">
              <a
                href={withDownloadParam(lightboxImage.url)}
                download={lightboxImage.filename || 'gambar.jpg'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold backdrop-blur-xs transition"
              >
                <Download className="w-4 h-4" />
                <span>Unduh</span>
              </a>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.filename || 'Preview Gambar'}
              className="max-h-[80vh] max-w-full rounded-2xl shadow-2xl object-contain bg-black/40"
            />
          </div>
        </div>
      )}
    </>
  );
};
