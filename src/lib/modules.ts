// Daftar pusat modul > sub-modul. Menu samping, judul, dan pengecekan akses membaca daftar ini.
//   leaderOnly : sub-modul hanya untuk leader divisi (dan akun akses penuh)
//   fullOnly   : modul hanya untuk akun akses penuh (developer/superadmin), mis. Sistem dan Wild Series
export interface SubModule { key: string; label: string; href: string; leaderOnly?: boolean }
//   hostOnly   : modul khusus akun host (portal "Saya"); akun host hanya bisa membuka modul ini
export interface Module { key: string; label: string; subs: SubModule[]; fullOnly?: boolean; hostOnly?: boolean;
  // staffOwners: staff hanya melihat modul ini bila divisinya ada di daftar (leader tetap ikut me.modules)
  staffOwners?: string[] }

export const MODULES: Module[] = [
  {
    key: 'saya', label: 'Saya', hostOnly: true, subs: [
      { key: 'beranda', label: 'Beranda', href: '/saya' },
      { key: 'jadwal', label: 'Jadwal Saya', href: '/saya/jadwal' },
      { key: 'tim', label: 'Jadwal Tim', href: '/saya/tim' },
      { key: 'kehadiran', label: 'Kehadiran Saya', href: '/saya/kehadiran' },
      { key: 'cuti', label: 'Cuti & Izin', href: '/saya/cuti' },
      { key: 'tukar', label: 'Tukar Shift', href: '/saya/tukar' },
    ],
  },
  { key: 'ringkasan', label: 'Ringkasan', subs: [{ key: 'overview', label: 'Overview', href: '/' }] },
  {
    key: 'marketplace', label: 'Marketplace', subs: [
      { key: 'shop', label: 'Shop', href: '/shop' },
      { key: 'video', label: 'Video', href: '/video' },
      { key: 'video_kelola', label: 'Kelola Shopee Video', href: '/video/kelola', leaderOnly: true },
      { key: 'finance', label: 'Keuangan', href: '/finance', leaderOnly: true },
    ],
  },
  {
    key: 'live', label: 'Live', subs: [
      { key: 'dashboard', label: 'Dashboard Live', href: '/live' },
      { key: 'host', label: 'Performa Host', href: '/live/host' },
      { key: 'komisi', label: 'Komisi Live', href: '/live/komisi', leaderOnly: true },
      { key: 'kalender', label: 'Kalender', href: '/live/kalender' },
      { key: 'kehadiran', label: 'Kehadiran Host', href: '/live/kehadiran' },
      { key: 'pengajuan', label: 'Pengajuan Host', href: '/live/pengajuan', leaderOnly: true },
      { key: 'misi', label: 'Misi Host', href: '/live/misi', leaderOnly: true },
      { key: 'pengaturan', label: 'Pengaturan Live', href: '/live/pengaturan', leaderOnly: true },
    ],
  },
  {
    key: 'kol', label: 'KOL & Affiliate', subs: [
      { key: 'ringkasan', label: 'Ringkasan', href: '/kol' },
      { key: 'samples', label: 'Sampel Kreator', href: '/kol/samples' },
      { key: 'affiliate', label: 'Daftar Affiliate', href: '/kol/affiliate' },
      { key: 'campaign', label: 'Campaign Affiliate', href: '/kol/campaign' },
      { key: 'tren', label: 'Tren & Sumber', href: '/kol/tren' },
      { key: 'video', label: 'Video Toko TikTok', href: '/kol/video' },
      { key: 'crm', label: 'CRM KOL', href: '/kol/crm' },
    ],
  },
  {
    key: 'crm', label: 'CRM', subs: [
      { key: 'ringkasan', label: 'Ringkasan CRM', href: '/crm/ringkasan' },
      { key: 'komisi', label: 'Komisi CS', href: '/crm', leaderOnly: true },
      { key: 'saya', label: 'Performa Saya', href: '/crm/saya' },
      { key: 'happiness', label: 'Customer Happiness', href: '/happiness' },
    ],
  },
  {
    key: 'ads', label: 'Ads', staffOwners: ['ads', 'marketplace'], subs: [
      { key: 'performa', label: 'Performa Ads', href: '/ads' },
      { key: 'target', label: 'Target Ads', href: '/ads/target' },
      { key: 'jam', label: 'Iklan Shopee per Jam', href: '/ads/jam' },
    ],
  },
  {
    // Kontrol promo per divisi + campaign bertarget. Sejak 15 Des 2026 leader bisa mengubah promo & iklan langsung ke marketplace (Kelola).
    key: 'promo', label: 'Promosi & Campaign', subs: [
      { key: 'promosi', label: 'Promosi', href: '/promo' },
      { key: 'campaign', label: 'Campaign', href: '/promo/campaign' },
      { key: 'kelola', label: 'Kelola Promo & Iklan', href: '/promo/kelola', leaderOnly: true },
    ],
  },
  { key: 'gudang', label: 'Gudang', subs: [{ key: 'ringkasan', label: 'Ringkasan Gudang', href: '/gudang' }, { key: 'sku', label: 'SKU & Bundling', href: '/sku' }, { key: 'logistik', label: 'Logistik & Katalog', href: '/gudang/logistik' }] },
  {
    key: 'creative', label: 'Creative', subs: [
      { key: 'studio', label: 'Studio Overview', href: '/creative' },
      { key: 'reels', label: 'Katalog Video Resmi', href: '/creative?tab=reels' },
      { key: 'funnel', label: 'Performa Funnel', href: '/creative?tab=funnel' },
      { key: 'pillars', label: 'Pillars & Products', href: '/creative?tab=pillars' },
      { key: 'intelligence', label: 'Creative Library', href: '/creative?tab=intelligence' },
      { key: 'market', label: 'Referensi Market', href: '/creative?tab=market' },
      { key: 'radar', label: 'Radar Kompetitor', href: '/creative?tab=radar' },
      { key: 'status', label: 'Status Data', href: '/creative?tab=status' },
    ],
  },
  {
    // Khusus akun akses penuh: perhitungan & kontrol Wild Series tanggung jawab pemilik (keputusan 7 Des 2026).
    key: 'wild', label: 'Wild Series', fullOnly: true, subs: [
      { key: 'ringkasan', label: 'Ringkasan', href: '/wild' },
      { key: 'penjualan', label: 'Penjualan', href: '/wild/penjualan' },
      { key: 'target', label: 'Target PKS', href: '/wild/target' },
      { key: 'kontrol', label: 'Kontrol PKS', href: '/wild/kontrol' },
      { key: 'pengajuan', label: 'Pengajuan Harga', href: '/wild/pengajuan' },
      { key: 'stok', label: 'Stok & PO', href: '/wild/stok' },
      { key: 'pembayaran', label: 'Pembayaran & Mutasi', href: '/wild/pembayaran' },
      { key: 'finance', label: 'Finance', href: '/wild/finance' },
      { key: 'report', label: 'Report NAI', href: '/wild/report' },
      { key: 'rekonsiliasi', label: 'Rekonsiliasi & Sumber', href: '/wild/rekonsiliasi' },
      { key: 'panduan', label: 'Panduan', href: '/wild/panduan' },
    ],
  },
  {
    key: 'sistem', label: 'Sistem', fullOnly: true, subs: [
      { key: 'health', label: 'Sync & Data Health', href: '/health' },
      { key: 'decisions', label: 'Decision Center', href: '/decisions' },
      { key: 'audit', label: 'Audit & Chat', href: '/audit' },
      { key: 'settings', label: 'Settings', href: '/settings' },
      { key: 'api', label: 'Dokumentasi API', href: '/dokumentasi-api' },
    ],
  },
];

// Susunan menu samping, dikelompokkan per fungsi bisnis (keputusan 14 Des 2026).
// Terpisah dari MODULES: grup menu boleh mencampur sub-modul dari modul akses yang berbeda,
// tetapi setiap item tetap disaring dengan akses modul aslinya. Hak akses divisi tidak berubah.
// Setiap sub-modul di MODULES harus muncul tepat satu kali di sini (dicek di modules.test.ts).
export interface NavGroupDef { key: string; label: string; items: [moduleKey: string, subKey: string][] }

export const NAV_GROUPS: NavGroupDef[] = [
  { key: 'saya', label: 'Saya', items: [['saya', 'beranda'], ['saya', 'jadwal'], ['saya', 'tim'], ['saya', 'kehadiran'], ['saya', 'cuti'], ['saya', 'tukar']] },
  { key: 'ringkasan', label: 'Ringkasan', items: [['ringkasan', 'overview']] },
  { key: 'penjualan', label: 'Penjualan', items: [['marketplace', 'shop'], ['marketplace', 'finance']] },
  { key: 'konten', label: 'Video & Konten', items: [['marketplace', 'video'], ['marketplace', 'video_kelola'], ['kol', 'video']] },
  {
    key: 'live', label: 'Live', items: [
      ['live', 'dashboard'], ['live', 'host'], ['live', 'kalender'], ['live', 'kehadiran'],
      ['live', 'komisi'], ['live', 'pengajuan'], ['live', 'misi'], ['live', 'pengaturan'],
    ],
  },
  { key: 'kol', label: 'KOL & Affiliate', items: [['kol', 'ringkasan'], ['kol', 'samples'], ['kol', 'affiliate'], ['kol', 'campaign'], ['kol', 'tren'], ['kol', 'crm']] },
  { key: 'promosi', label: 'Iklan & Promosi', items: [['ads', 'performa'], ['ads', 'target'], ['ads', 'jam'], ['promo', 'promosi'], ['promo', 'campaign'], ['promo', 'kelola']] },
  { key: 'crm', label: 'CRM', items: [['crm', 'ringkasan'], ['crm', 'komisi'], ['crm', 'saya'], ['crm', 'happiness']] },
  { key: 'gudang', label: 'Gudang & Produk', items: [['gudang', 'ringkasan'], ['gudang', 'sku'], ['gudang', 'logistik']] },
  {
    key: 'creative', label: 'Creative', items: [
      ['creative', 'studio'], ['creative', 'reels'], ['creative', 'funnel'], ['creative', 'pillars'],
      ['creative', 'intelligence'], ['creative', 'market'], ['creative', 'radar'], ['creative', 'status'],
    ],
  },
  {
    key: 'wild', label: 'Wild Series', items: [
      ['wild', 'ringkasan'], ['wild', 'penjualan'], ['wild', 'target'], ['wild', 'kontrol'], ['wild', 'pengajuan'], ['wild', 'stok'],
      ['wild', 'pembayaran'], ['wild', 'finance'], ['wild', 'report'], ['wild', 'rekonsiliasi'], ['wild', 'panduan'],
    ],
  },
  { key: 'sistem', label: 'Sistem', items: [['sistem', 'health'], ['sistem', 'decisions'], ['sistem', 'audit'], ['sistem', 'settings'], ['sistem', 'api']] },
];

export const ACCESS_MODULES =MODULES.filter((m) => !m.fullOnly && !m.hostOnly).map((m) => ({ key: m.key, label: m.label }));

export function findSub(moduleKey: string, subKey: string): { mod: Module; sub: SubModule } | null {
  const mod = MODULES.find((m) => m.key === moduleKey);
  const sub = mod?.subs.find((s) => s.key === subKey);
  return mod && sub ? { mod, sub } : null;
}
