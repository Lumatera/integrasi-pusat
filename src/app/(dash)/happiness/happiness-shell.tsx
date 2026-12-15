'use client';

import './tailwind.css';
import { Suspense, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CustomerHappinessModule } from '@/components/team-dea/components/CustomerHappinessModule';
import { mockCustomerHappinessSummary } from '@/components/team-dea/data/mockData';
import { HappinessTabs } from './happiness-tabs';
import type {
  DailyChatSummary,
  WacommerceOrderRecord,
  WahaSyncStatus,
} from '@/components/team-dea/services/crmDataSource';
import type { TriKpiInput } from '@/lib/happiness/tri-kpi';

interface HappinessShellProps {
  initialOrders: WacommerceOrderRecord[];
  initialChatsByDate: Record<string, DailyChatSummary>;
  initialWahaStatus: WahaSyncStatus;
  initialSource: 'live' | 'snapshot';
  initialSyncedAt: string;
  triMonths: Record<string, Partial<TriKpiInput>>;
  canEditTri: boolean;
  metaSpend: Record<string, number>;
}

export function HappinessShell({
  initialOrders,
  initialChatsByDate,
  initialWahaStatus,
  initialSource,
  initialSyncedAt,
  triMonths,
  canEditTri,
  metaSpend,
}: HappinessShellProps) {
  const router = useRouter();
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
      <HappinessTabs active="overview" />

      <div className="team-dea-scope bg-[#F8FAFC] text-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80">
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Memuat Overview…</div>}>
          <CustomerHappinessModule
            summary={mockCustomerHappinessSummary}
            orders={orders}
            chatsByDate={chatsByDate}
            wahaStatus={wahaStatus}
            dataSource={dataSource}
            syncedAt={syncedAt}
            isSyncing={isSyncing}
            onRefreshLive={handleRefreshLive}
            onOpenLiveChats={() => router.push('/happiness/live-chat')}
            triMonths={triMonths}
            canEditTri={canEditTri}
            metaSpend={metaSpend}
          />
        </Suspense>
      </div>
    </div>
  );
}
