'use client';

import '../happiness/tailwind.css';
import CreativeStudioApp from '@/components/creative/CreativeStudioApp';

export function CreativeShell() {
  return (
    <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200/80">
      <CreativeStudioApp />
    </div>
  );
}
