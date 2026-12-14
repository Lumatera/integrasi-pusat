'use client';

import '../tailwind.css';
import { useEffect, useState } from 'react';
import { LiveChatsModule } from '@/components/team-dea/components/LiveChatsModule';
import type { LiveChatIntent } from '@/components/team-dea/types';
import { HappinessTabs, LIVE_CHAT_INTENT_STORAGE_KEY } from '../happiness-tabs';

export function LiveChatShell({ initialIntent }: { initialIntent?: LiveChatIntent | null }) {
  const [intent, setIntent] = useState<LiveChatIntent | null>(initialIntent ?? null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(LIVE_CHAT_INTENT_STORAGE_KEY);
      if (raw) {
        sessionStorage.removeItem(LIVE_CHAT_INTENT_STORAGE_KEY);
        const parsed = JSON.parse(raw) as LiveChatIntent;
        if (parsed?.waId) setIntent(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <div className="space-y-4">
      <HappinessTabs active="live-chat" />

      <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
        <LiveChatsModule
          initialIntent={intent}
          onClearIntent={() => setIntent(null)}
        />
      </div>
    </div>
  );
}
