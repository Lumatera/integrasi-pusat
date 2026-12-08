import type { Filters } from '@/lib/filters';

// Query string filter (preset/rentang/platform) supaya pindah antara daftar dan detail video tidak mereset filter.
function filterQuery(f: Filters): string {
  const q = new URLSearchParams();
  if (f.preset === 'custom') { q.set('preset', 'custom'); q.set('from', f.from); q.set('to', f.to); }
  else if (f.preset !== '7d') q.set('preset', f.preset);
  if (f.platform !== 'all') q.set('platform', f.platform);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const videoListHref = (f: Filters) => `/video${filterQuery(f)}`;
export const videoHref = (f: Filters, platform: string, id: string) =>
  `/video/${encodeURIComponent(platform)}/${encodeURIComponent(id)}${filterQuery(f)}`;
