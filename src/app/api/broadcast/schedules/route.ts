import { NextRequest } from 'next/server';
import { runLegacyHandler } from '@/lib/happiness/node-adapter';
import handler from '@/lib/happiness/legacy-api/broadcast/schedules.mjs';

export async function GET(req: NextRequest) {
  return runLegacyHandler(req, handler, 'broadcast');
}
export async function POST(req: NextRequest) {
  return runLegacyHandler(req, handler, 'broadcast');
}
export async function PATCH(req: NextRequest) {
  return runLegacyHandler(req, handler, 'broadcast');
}
export async function DELETE(req: NextRequest) {
  return runLegacyHandler(req, handler, 'broadcast');
}
