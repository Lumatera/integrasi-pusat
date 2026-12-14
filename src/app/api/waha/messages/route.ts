import { NextRequest } from 'next/server';
import { runLegacyHandler } from '@/lib/happiness/node-adapter';
import handler from '@/lib/happiness/legacy-api/waha/messages.mjs';

export async function GET(req: NextRequest) {
  return runLegacyHandler(req, handler, 'live-chat');
}
