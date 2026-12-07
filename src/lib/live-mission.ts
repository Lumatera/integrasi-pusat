// Mission Program (misi video host): metrik, label, dan tipe hasil live_mission_progress().
export const METRICS = {
  video_count: { label: 'Jumlah video', unit: 'video' },
  views: { label: 'Views', unit: 'views' },
  likes: { label: 'Like', unit: 'like' },
  comments: { label: 'Komentar', unit: 'komentar' },
  shares: { label: 'Share', unit: 'share' },
  gmv: { label: 'Omzet video', unit: 'rupiah' },
} as const;
export type Metric = keyof typeof METRICS;
export const isMetric = (m: string): m is Metric => m in METRICS;
export const PLATFORM_LABEL: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', all: 'TikTok + Shopee' };

export interface Criterion { metric: Metric; target: number; actual: number; done: boolean }
export interface MissionProgress {
  mission_id: number; title: string; description: string | null; platform: string; start_date: string; end_date: string;
  reward: number; active: boolean; host_code: string; criteria: Criterion[]; done: boolean; completed_at: string | null; paid_at: string | null;
}
export const missionStatus = (p: Pick<MissionProgress, 'paid_at' | 'completed_at' | 'done'>) =>
  p.paid_at ? 'Dibayar' : p.completed_at || p.done ? 'Selesai' : 'Berjalan';
