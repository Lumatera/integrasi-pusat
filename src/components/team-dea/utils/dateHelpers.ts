/**
 * Date & phone normalization helpers for Multi-Channel Period Filtering & Deduplication
 */

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function normalizePhone(p: string | null | undefined): string {
  if (!p) return '';
  let clean = String(p).replace(/[^0-9]/g, '');
  if (clean.startsWith('0')) clean = '62' + clean.slice(1);
  else if (clean.startsWith('8')) clean = '62' + clean;
  return clean;
}

/**
 * Parse DD/MM/YYYY, D/M/YYYY, or ISO YYYY-MM-DD into Date, YYYY-MM monthKey, and daysAgo
 */
export function parseOrderDate(dateStr: string | null | undefined): {
  date: Date | null;
  monthKey: string;
  daysAgo: number | null;
} {
  if (!dateStr || dateStr === '-') {
    return { date: null, monthKey: '', daysAgo: null };
  }

  let date: Date | null = null;
  let monthKey = '';

  // ISO format: YYYY-MM-DD...
  const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    date = new Date(y, m, d);
    monthKey = `${isoMatch[1]}-${isoMatch[2]}`;
  } else {
    // D/M/YYYY or DD/MM/YYYY
    const parts = dateStr.trim().split(/[\/\-]/);
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      let y = parseInt(parts[2], 10);
      if (!isNaN(d) && !isNaN(m) && !isNaN(y)) {
        if (y < 100) y += 2000;
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          date = new Date(y, m - 1, d);
          monthKey = `${y}-${String(m).padStart(2, '0')}`;
        }
      }
    }
  }

  if (!date || isNaN(date.getTime())) {
    return { date: null, monthKey: '', daysAgo: null };
  }

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const daysAgo = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

  return { date, monthKey, daysAgo };
}

export function formatMonthKeyLabel(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  const monthName = MONTH_NAMES_ID[monthIdx] || match[2];
  return `${monthName} ${year}`;
}

export type CallbackRecencyBucket = 'recent' | 'ideal' | 'followup' | 'winback' | 'unknown';

export function getCallbackRecency(daysAgo: number | null): {
  bucket: CallbackRecencyBucket;
  label: string;
  badgeClass: string;
} {
  if (daysAgo === null) {
    return {
      bucket: 'unknown',
      label: 'Siap Callback',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  if (daysAgo < 30) {
    return {
      bucket: 'recent',
      label: `${daysAgo}h lalu · Baru Beli`,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (daysAgo <= 90) {
    return {
      bucket: 'ideal',
      label: `${daysAgo}h lalu · Ideal Callback`,
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    };
  }
  if (daysAgo <= 180) {
    return {
      bucket: 'followup',
      label: `${daysAgo}h lalu · Follow-Up`,
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }
  return {
    bucket: 'winback',
    label: `${daysAgo}h lalu · Winback`,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  };
}
