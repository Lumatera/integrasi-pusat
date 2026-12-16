import { json, publicOrigin } from '@/lib/mcp/oauth';

// RFC 9728: resource /api/mcp dilindungi authorization server di origin yang sama
export function GET(req: Request) {
  const origin = publicOrigin(req);
  return json({
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ['mcp:read'],
    bearer_methods_supported: ['header'],
    resource_name: 'Pusat Integrasi',
  }, 200, { 'cache-control': 'public, max-age=3600' });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': '*' } });
}
