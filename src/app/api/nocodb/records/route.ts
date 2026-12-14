import { NextRequest } from 'next/server';
import { runLegacyHandler } from '@/lib/happiness/node-adapter';
import handler from '@/lib/happiness/legacy-api/nocodb/records.mjs';

export async function GET(req: NextRequest) {
  return runLegacyHandler(req, handler, 'cdp');
}
export async function POST(req: NextRequest) {
  return runLegacyHandler(req, handler, 'cdp');
}
export async function PATCH(req: NextRequest) {
  return runLegacyHandler(req, handler, 'cdp');
}
export async function PUT(req: NextRequest) {
  return runLegacyHandler(req, handler, 'cdp');
}
