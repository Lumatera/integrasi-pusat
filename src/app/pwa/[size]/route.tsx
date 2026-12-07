import { appIcon } from '@/lib/app-icon';

// /pwa/192 dan /pwa/512: ikon PNG untuk manifest dan badge notifikasi
export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const n = Number((await params).size);
  return appIcon([72, 96, 192, 512].includes(n) ? n : 192);
}
