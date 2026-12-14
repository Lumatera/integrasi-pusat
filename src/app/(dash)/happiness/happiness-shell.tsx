'use client';

import './tailwind.css';
import { useState } from 'react';
import { CustomerHappinessModule } from '@/components/team-dea/components/CustomerHappinessModule';
import { mockCustomerHappinessSummary } from '@/components/team-dea/data/mockData';
import type {
  DailyChatSummary,
  WacommerceOrderRecord,
  WahaSyncStatus,
} from '@/components/team-dea/services/crmDataSource';

interface HappinessShellProps {
  initialOrders: WacommerceOrderRecord[];
  initialChatsByDate: Record<string, DailyChatSummary>;
  initialWahaStatus: WahaSyncStatus;
  initialSource: 'live' | 'snapshot';
  initialSyncedAt: string;
}

export function HappinessShell({
  initialOrders,
  initialChatsByDate,
  initialWahaStatus,
  initialSource,
  initialSyncedAt,
}: HappinessShellProps) {
  const [orders, setOrders] = useState<WacommerceOrderRecord[]>(initialOrders);
  const [chatsByDate, setChatsByDate] = useState<Record<string, DailyChatSummary>>(initialChatsByDate);
  const [wahaStatus, setWahaStatus] = useState<WahaSyncStatus>(initialWahaStatus);
  const [dataSource, setDataSource] = useState<'live' | 'snapshot'>(initialSource);
  const [syncedAt, setSyncedAt] = useState<string>(initialSyncedAt);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleRefreshLive = async () => {
    setIsSyncing(true);
    try {
      const [ordRes, chatRes] = await Promise.all([
        fetch(`/api/wacommerce/orders?_t=${Date.now()}`, { cache: 'no-store' }),
        fetch(`/api/wacommerce/chats-summary?_t=${Date.now()}`, { cache: 'no-store' }),
      ]);
      if (ordRes.ok) {
        const ordJson = await ordRes.json();
        if (Array.isArray(ordJson?.data)) {
          setOrders(ordJson.data);
          setDataSource(ordJson.source === 'live' ? 'live' : 'snapshot');
          if (ordJson.syncedAt) setSyncedAt(ordJson.syncedAt);
        }
      }
      if (chatRes.ok) {
        const chatJson = await chatRes.json();
        if (chatJson?.byDate) setChatsByDate(chatJson.byDate);
        if (chatJson?.wahaStatus) setWahaStatus(chatJson.wahaStatus);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      <nav className="tabs" aria-label="Sub-tab Customer Happiness">
        <a href="/happiness" aria-current="page">
          Overview
        </a>
        <span className="chip" title="Tahap migrasi berikutnya">
          CDP (Segera)
        </span>
        <span className="chip" title="Tahap migrasi berikutnya">
          Live Chat (Segera)
        </span>
        <span className="chip" title="Tahap migrasi berikutnya">
          Broadcast Center (Segera)
        </span>
      </nav>

      <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
        <CustomerHappinessModule
          summary={mockCustomerHappinessSummary}
          orders={orders}
          chatsByDate={chatsByDate}
          wahaStatus={wahaStatus}
          dataSource={dataSource}
          syncedAt={syncedAt}
          isSyncing={isSyncing}
          onRefreshLive={handleRefreshLive}
        />
      </div>
    </div>
  );
}
