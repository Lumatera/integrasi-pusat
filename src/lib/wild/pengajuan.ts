// Alur Pengajuan Harga khusus Wild Series (fungsi murni, diuji di pengajuan.test.ts).
// Draft BD → Review tim → Persetujuan NAI (dicatat dengan bukti; persetujuan terjadi di luar situs) → Pelaksanaan → Evaluasi.

export type Role = 'bd' | 'marketplace' | 'finance' | 'pemilik';
export type Status = 'draft' | 'review' | 'nai' | 'approved' | 'rejected' | 'implemented' | 'evaluated' | 'cancelled';

export const ROLE_LABEL: Record<Role, string> = { bd: 'Business Development', marketplace: 'Marketplace', finance: 'Finance', pemilik: 'Pemilik' };
export const STATUS_LABEL: Record<Status, string> = {
  draft: 'Draft BD', review: 'Review tim', nai: 'Menunggu persetujuan NAI', approved: 'Disetujui NAI', rejected: 'Ditolak NAI',
  implemented: 'Dilaksanakan', evaluated: 'Dievaluasi', cancelled: 'Dibatalkan',
};
export const STEPS: { label: string; statuses: Status[] }[] = [
  { label: 'Draft BD', statuses: ['draft'] }, { label: 'Review tim', statuses: ['review'] },
  { label: 'Persetujuan NAI', statuses: ['nai', 'approved', 'rejected'] }, { label: 'Pelaksanaan', statuses: ['implemented'] }, { label: 'Evaluasi', statuses: ['evaluated'] },
];

export interface Transition { to: Status; label: string; roles: Role[]; needs?: 'note' | 'nai_ref' | 'evaluation'; danger?: boolean }

// Perpindahan status yang boleh dari setiap status, beserta peran yang boleh melakukannya.
export const TRANSITIONS: Record<Status, Transition[]> = {
  draft: [
    { to: 'review', label: 'Ajukan ke tim', roles: ['bd', 'pemilik'] },
    { to: 'cancelled', label: 'Batalkan', roles: ['bd', 'pemilik'], needs: 'note', danger: true },
  ],
  review: [
    { to: 'nai', label: 'Teruskan ke NAI', roles: ['marketplace', 'finance', 'pemilik'], needs: 'note' },
    { to: 'draft', label: 'Kembalikan ke BD', roles: ['marketplace', 'finance', 'pemilik'], needs: 'note' },
    { to: 'cancelled', label: 'Batalkan', roles: ['pemilik'], needs: 'note', danger: true },
  ],
  nai: [
    { to: 'approved', label: 'Catat disetujui NAI', roles: ['pemilik'], needs: 'nai_ref' },
    { to: 'rejected', label: 'Catat ditolak NAI', roles: ['pemilik'], needs: 'nai_ref', danger: true },
  ],
  approved: [
    { to: 'implemented', label: 'Tandai dilaksanakan', roles: ['marketplace', 'pemilik'] },
    { to: 'cancelled', label: 'Batalkan', roles: ['pemilik'], needs: 'note', danger: true },
  ],
  implemented: [{ to: 'evaluated', label: 'Catat evaluasi', roles: ['finance', 'pemilik'], needs: 'evaluation' }],
  rejected: [], evaluated: [], cancelled: [],
};

export function allowedTransitions(status: Status, role: Role | null): Transition[] {
  if (!role) return [];
  return (TRANSITIONS[status] ?? []).filter((t) => t.roles.includes(role));
}

// Validasi satu perpindahan: mengembalikan pesan error (Indonesia) atau null bila sah.
export function checkTransition(status: Status, to: Status, role: Role | null, input: { note?: string | null; naiRef?: string | null; evaluation?: string | null }): string | null {
  const t = (TRANSITIONS[status] ?? []).find((x) => x.to === to);
  if (!t) return `Status ${STATUS_LABEL[status]} tidak bisa diubah ke ${STATUS_LABEL[to]}.`;
  if (!role || !t.roles.includes(role)) return `Langkah "${t.label}" hanya untuk peran ${t.roles.map((r) => ROLE_LABEL[r]).join(' / ')}.`;
  if (t.needs === 'note' && !input.note?.trim()) return 'Isi catatan / alasan.';
  if (t.needs === 'nai_ref' && !input.naiRef?.trim()) return 'Isi referensi bukti keputusan NAI (mis. email/chat/surat dan tanggalnya).';
  if (t.needs === 'evaluation' && !input.evaluation?.trim()) return 'Isi hasil evaluasi (qty, dampak ke target, dampak ke kewajiban).';
  return null;
}
