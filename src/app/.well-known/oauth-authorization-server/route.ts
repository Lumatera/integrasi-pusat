import { authServerMetadata, json, publicOrigin } from '@/lib/mcp/oauth';

// RFC 8414: metadata authorization server untuk klien MCP (ChatGPT, claude.ai)
export function GET(req: Request) {
  return json(authServerMetadata(publicOrigin(req)), 200, { 'cache-control': 'public, max-age=3600' });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': '*' } });
}
