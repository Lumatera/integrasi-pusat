import { NextRequest } from 'next/server';
import { runLegacyHandler } from '@/lib/happiness/node-adapter';
import handler from '@/lib/happiness/legacy-api/waha/send.mjs';

// Kiriman massal Broadcast Studio. subKey 'broadcast' => wajib canBroadcast (leader CRM, staff yang ditunjuk, akses penuh).
export async function POST(req: NextRequest) {
  return runLegacyHandler(req, handler, 'broadcast');
}
