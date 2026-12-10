import { requirePage } from '@/lib/access';
import { ApiDocs } from './content';

// Sistem › Dokumentasi API (khusus akun akses penuh). Isi halaman di content.tsx, data endpoint di endpoints.ts.
export default async function ApiDocsPage() {
  await requirePage('sistem', 'api');
  return <ApiDocs />;
}
