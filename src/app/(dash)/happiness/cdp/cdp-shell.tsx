'use client';

import '../tailwind.css';
import { MasterDatabaseModule } from '@/components/team-dea/components/MasterDatabaseModule';
import { HappinessTabs } from '../happiness-tabs';

export function CdpShell() {
  return (
    <div className="space-y-4">
      <HappinessTabs active="cdp" />

      <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
        <MasterDatabaseModule />
      </div>
    </div>
  );
}
