// Daftar pusat modul > sub-modul. Menu samping, judul, dan pengecekan akses membaca daftar ini.
//   leaderOnly : sub-modul hanya untuk leader divisi (dan akun akses penuh)
//   fullOnly   : modul hanya untuk akun akses penuh (developer/superadmin)
export interface SubModule { key: string; label: string; href: string; leaderOnly?: boolean }
export interface Module { key: string; label: string; subs: SubModule[]; fullOnly?: boolean }

export const MODULES: Module[] = [
  { key: 'ringkasan', label: 'Ringkasan', subs: [{ key: 'overview', label: 'Overview', href: '/' }] },
  {
    key: 'marketplace', label: 'Marketplace', subs: [
      { key: 'shop', label: 'Shop', href: '/shop' },
      { key: 'video', label: 'Video', href: '/video' },
      { key: 'finance', label: 'Keuangan', href: '/finance', leaderOnly: true },
    ],
  },
  {
    key: 'live', label: 'Live', subs: [
      { key: 'dashboard', label: 'Dashboard Live', href: '/live' },
      { key: 'host', label: 'Performa Host', href: '/live/host' },
      { key: 'jadwal', label: 'Jadwal Host', href: '/live/jadwal' },
      { key: 'komisi', label: 'Komisi Host', href: '/live/komisi', leaderOnly: true },
      { key: 'kalender', label: 'Kalender Campaign', href: '/live/kalender' },
      { key: 'pengaturan', label: 'Pengaturan Live', href: '/live/pengaturan', leaderOnly: true },
    ],
  },
  {
    key: 'kol', label: 'KOL & Affiliate', subs: [
      { key: 'ringkasan', label: 'Ringkasan', href: '/kol' },
      { key: 'samples', label: 'Sampel Kreator', href: '/kol/samples' },
      { key: 'affiliate', label: 'Daftar Affiliate', href: '/kol/affiliate' },
      { key: 'tren', label: 'Tren & Sumber', href: '/kol/tren' },
      { key: 'video', label: 'Video Toko TikTok', href: '/kol/video' },
      { key: 'crm', label: 'CRM KOL', href: '/kol/crm' },
    ],
  },
  {
    key: 'ads', label: 'Ads', subs: [
      { key: 'performa', label: 'Performa Ads', href: '/ads' },
      { key: 'target', label: 'Target Ads', href: '/ads/target' },
    ],
  },
  { key: 'gudang', label: 'Gudang', subs: [{ key: 'sku', label: 'SKU & Bundling', href: '/sku' }] },
  {
    key: 'sistem', label: 'Sistem', fullOnly: true, subs: [
      { key: 'health', label: 'Sync & Data Health', href: '/health' },
      { key: 'decisions', label: 'Decision Center', href: '/decisions' },
      { key: 'settings', label: 'Settings', href: '/settings' },
    ],
  },
];

export const ACCESS_MODULES = MODULES.filter((m) => !m.fullOnly).map((m) => ({ key: m.key, label: m.label }));

export function findSub(moduleKey: string, subKey: string): { mod: Module; sub: SubModule } | null {
  const mod = MODULES.find((m) => m.key === moduleKey);
  const sub = mod?.subs.find((s) => s.key === subKey);
  return mod && sub ? { mod, sub } : null;
}
