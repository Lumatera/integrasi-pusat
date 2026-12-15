import { Document, Page, Text, renderToBuffer } from '@react-pdf/renderer';

// SEMENTARA: diagnosis respons PDF di production (tanpa data). Hapus setelah selesai.
export async function GET() {
  const buf = await renderToBuffer(<Document><Page size="A4"><Text>Tes PDF</Text></Page></Document>);
  return new Response(new Uint8Array(buf), {
    headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="tes.pdf"', 'cache-control': 'no-store' },
  });
}
