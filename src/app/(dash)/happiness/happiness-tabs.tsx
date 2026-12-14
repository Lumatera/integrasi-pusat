import Link from 'next/link';
import type { LiveChatIntent } from '@/components/team-dea/types';

export type HappinessTabKey = 'overview' | 'cdp' | 'live-chat' | 'broadcast';

export const LIVE_CHAT_INTENT_STORAGE_KEY = 'teamdea_livechat_intent';

export function navigateToLiveChat(
  push: (href: string) => void,
  intent: LiveChatIntent,
) {
  try {
    sessionStorage.setItem(LIVE_CHAT_INTENT_STORAGE_KEY, JSON.stringify(intent));
  } catch {
    // Ignore storage errors; query params below still carry single-contact intent
  }
  const qs = new URLSearchParams();
  if (intent.waId) qs.set('waId', intent.waId);
  if (intent.name) qs.set('name', intent.name);
  if (intent.draftMessage) qs.set('message', intent.draftMessage);
  push(`/happiness/live-chat?${qs.toString()}`);
}

export function HappinessTabs({ active }: { active: HappinessTabKey }) {
  return (
    <nav className="tabs" aria-label="Sub-tab Customer Happiness">
      <Link href="/happiness" aria-current={active === 'overview' ? 'page' : undefined}>
        Overview
      </Link>
      <Link href="/happiness/cdp" aria-current={active === 'cdp' ? 'page' : undefined}>
        CDP
      </Link>
      <Link href="/happiness/live-chat" aria-current={active === 'live-chat' ? 'page' : undefined}>
        Live Chat
      </Link>
      <Link href="/happiness/broadcast" aria-current={active === 'broadcast' ? 'page' : undefined}>
        Broadcast Center
      </Link>
    </nav>
  );
}
