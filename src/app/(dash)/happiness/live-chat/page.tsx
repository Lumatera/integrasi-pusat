import { requirePage } from '@/lib/access';
import { PageHead } from '@/components/page-head';
import type { LiveChatIntent } from '@/components/team-dea/types';
import { LiveChatShell } from './live-chat-shell';

export default async function CustomerHappinessLiveChatPage({
  searchParams,
}: PageProps<'/happiness/live-chat'>) {
  await requirePage('happiness', 'live-chat');
  const sp = await searchParams;
  const waId = typeof sp.waId === 'string' ? sp.waId : '';
  const name = typeof sp.name === 'string' ? sp.name : '';
  const message = typeof sp.message === 'string' ? sp.message : '';

  const initialIntent: LiveChatIntent | null = waId
    ? { waId, name: name || waId, draftMessage: message || '' }
    : null;

  return (
    <>
      <PageHead
        title="Customer Happiness — Live Chat"
        desc="Live Chat WhatsApp Business (WAHA) & antrean pesan customer."
        source="WAHA Live Session"
      />

      <LiveChatShell initialIntent={initialIntent} />
    </>
  );
}
