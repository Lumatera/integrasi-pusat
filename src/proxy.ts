import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Lapisan pertama: request ke halaman dashboard tanpa cookie sesi langsung diarahkan ke /login sebelum render.
// Validasi sesi yang sebenarnya (hash token di admin_sessions) tetap dilakukan di setiap halaman lewat requireSession().
export function proxy(request: NextRequest) {
  if (!request.cookies.get('pi_session')?.value) {
    const url = new URL('/login', request.url);
    url.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/shop/:path*', '/live/:path*', '/video/:path*', '/kol/:path*', '/ads/:path*', '/crm/:path*', '/sku/:path*', '/finance/:path*', '/akses', '/akun', '/health/:path*', '/decisions/:path*', '/settings/:path*', '/dokumentasi-api', '/saya/:path*', '/wild/:path*'],
};
