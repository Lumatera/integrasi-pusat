'use client';

import '../tailwind.css';
import { useState } from 'react';
import { LiveChatsModule } from '@/components/team-dea/components/LiveChatsModule';
import type { LiveChatIntent } from '@/components/team-dea/types';
import { HappinessTabs, LIVE_CHAT_INTENT_STORAGE_KEY } from '../happiness-tabs';

function readStoredIntent(fallback?: LiveChatIntent | null): LiveChatIntent | null {
  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(LIVE_CHAT_INTENT_STORAGE_KEY);
      if (raw) {
        sessionStorage.removeItem(LIVE_CHAT_INTENT_STORAGE_KEY);
        const parsed = JSON.parse(raw) as LiveChatIntent;
        if (parsed?.waId) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return fallback ?? null;
}

export function LiveChatShell({ initialIntent }: { initialIntent?: LiveChatIntent | null }) {
  const [intent, setIntent] = useState<LiveChatIntent | null>(() => readStoredIntent(initialIntent));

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
