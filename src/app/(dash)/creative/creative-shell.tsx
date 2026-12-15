'use client';

import '../happiness/tailwind.css';
import { Suspense } from 'react';
import CreativeStudioApp from '@/components/creative/CreativeStudioApp';

export function CreativeShell() {
  return (
    <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200/80">
      <Suspense fallback={<div className="p-6 text-xs text-zinc-500">Memuat Creative Studio…</div>}>
        <CreativeStudioApp />
      </Suspense>
    </div>
  );
}
