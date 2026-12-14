'use client';

import '../tailwind.css';
import { useRouter } from 'next/navigation';
import { BroadcastStudioModule } from '@/components/team-dea/components/BroadcastStudioModule';
import { HappinessTabs, navigateToLiveChat } from '../happiness-tabs';

export function BroadcastShell() {
  const router = useRouter();

  return (
    <div className="space-y-4">
      <HappinessTabs active="broadcast" />

      <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
        <BroadcastStudioModule
          onOpenInLiveChat={(intent) => navigateToLiveChat((h) => router.push(h), intent)}
        />
      </div>
    </div>
  );
}
