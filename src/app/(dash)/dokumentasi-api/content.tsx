import Link from 'next/link';
import { PageHead } from '@/components/page-head';
import { Code } from './code';
import { ENDPOINT_COUNT, GROUPS, MCP_TOOLS } from './endpoints';

const BASE = 'https://integrasi-pusat.vercel.app';
const anchor = (scope: string) => `scope-${scope.replace(/[^a-z]/g, '-')}`;

const QUICK = [
  { lang: 'curl', code: `curl -s "${BASE}/data/v1/connections" \\\n  -H "x-api-key: $PI_KEY"` },
  { lang: 'JavaScript', code: `const res = await fetch('${BASE}/data/v1/connections', {\n  headers: { 'x-api-key': process.env.PI_KEY },\n});\nif (!res.ok) throw new Error((await res.json()).error);\nconst { data } = await res.json();` },
  { lang: 'Python', code: `import os, requests\n\nr = requests.get(\n    "${BASE}/data/v1/connections",\n    headers={"x-api-key": os.environ["PI_KEY"]},\n    timeout=30,\n)\nr.raise_for_status()\ndata = r.json()["data"]` },
];
const PAGING = [
  { lang: 'JavaScript', code: `// Ambil semua pesanan Shopee satu koneksi, 200 per halaman\nconst all = [];\nfor (let offset = 0; ; offset += 200) {\n  const url = \`${BASE}/data/v1/seller/orders/shopee?connection_id=\${CID}&limit=200&offset=\${offset}\`;\n  const { data } = await (await fetch(url, { headers: { 'x-api-key': process.env.PI_KEY } })).json();\n  all.push(...data);\n  if (data.length < 200) break;\n}` },
  { lang: 'Python', code: `rows, offset = [], 0\nwhile True:\n    r = requests.get(f"${BASE}/data/v1/seller/orders/shopee",\n        params={"connection_id": CID, "limit": 200, "offset": offset},\n        headers={"x-api-key": os.environ["PI_KEY"]}, timeout=30)\n    batch = r.json()["data"]\n    rows += batch\n    if len(batch) < 200: break\n    offset += 200` },
];
const MCP_CLIENTS = [
  { lang: 'Hermes', code: `# ~/.hermes/config.yaml\nmcp_servers:\n  pusat_integrasi:\n    url: ${BASE}/api/mcp\n    headers:\n      Authorization: "Bearer \${PUSAT_INTEGRASI_MCP_KEY}"\n\n# ~/.hermes/.env\nPUSAT_INTEGRASI_MCP_KEY=pi_…` },
  { lang: 'Claude Code', code: `claude mcp add --transport http pusat-integrasi ${BASE}/api/mcp \\\n  --header "Authorization: Bearer pi_…"` },
  { lang: 'Claude Desktop', code: `{\n  "mcpServers": {\n    "pusat-integrasi": {\n      "command": "npx",\n      "args": ["-y", "mcp-remote", "${BASE}/api/mcp",\n               "--header", "Authorization: Bearer \${PI_KEY}"],\n      "env": { "PI_KEY": "pi_…" }\n    }\n  }\n}` },
  { lang: 'ChatGPT (API)', code: `{\n  "type": "mcp",\n  "server_label": "pusat_integrasi",\n  "server_url": "${BASE}/api/mcp",\n  "headers": { "Authorization": "Bearer pi_…" },\n  "require_approval": "never"\n}` },
];

export function ApiDocs() {
  const scopes = [...GROUPS.map((g) => ({ scope: g.scope, title: g.title, sensitive: g.sensitive })), { scope: 'orders:read · products:read · returns:read', title: 'Path lama (setara seller:read)', sensitive: false }];
  return (
    <>
      <PageHead title="Dokumentasi API" desc={`Cara sistem lain dan aplikasi AI terhubung ke Pusat Integrasi: ${ENDPOINT_COUNT} endpoint REST di ${GROUPS.length} scope, plus server MCP untuk AI.`} bare />
      <div className="apidoc">
        <nav className="apidoc-nav" aria-label="Isi dokumentasi">
          <b>Mulai</b>
          <a href="#ringkas">Dua cara terhubung</a>
          <a href="#mulai">Mulai cepat</a>
          <a href="#auth">Autentikasi &amp; keamanan</a>
          <a href="#konvensi">Konvensi &amp; error</a>
          <b>Referensi REST</b>
          {GROUPS.map((g) => <a key={g.scope} href={`#${anchor(g.scope)}`}>{g.title}</a>)}
          <b>AI</b>
          <a href="#mcp">Server MCP</a>
        </nav>

        <div className="apidoc-main">
          <section className="panel" id="ringkas">
            <div className="panel-head"><h2>Dua cara terhubung</h2></div>
            <div className="apidoc-two">
              <div>
                <h3>REST API Data v1</h3>
                <p>Untuk aplikasi dan sistem lain (dashboard tim, CDP, spreadsheet otomatis, ERP). Permintaan <code>GET</code> biasa, respons JSON.</p>
                <dl className="apidoc-kv"><dt>Base URL</dt><dd><code>{BASE}/data/v1</code></dd><dt>Autentikasi</dt><dd>Header <code>x-api-key</code></dd><dt>Metode</dt><dd>Hanya <code>GET</code> (baca)</dd></dl>
              </div>
              <div>
                <h3>Server MCP untuk AI</h3>
                <p>Untuk aplikasi AI (Hermes, Claude, ChatGPT) yang menganalisis data lewat alat siap pakai. Model AI mengikuti aplikasi masing-masing.</p>
                <dl className="apidoc-kv"><dt>URL</dt><dd><code>{BASE}/api/mcp</code></dd><dt>Autentikasi</dt><dd>Header <code>Authorization: Bearer</code></dd><dt>Transport</dt><dd>Streamable HTTP, hanya baca</dd></dl>
              </div>
            </div>
            <p className="small muted">Kedua cara memakai kunci yang sama jenisnya, dibuat di <Link href="/settings?tab=api">Settings › Kunci API</Link>. Buat satu kunci per sistem/aplikasi agar bisa dicabut terpisah.</p>
          </section>

          <section className="panel" id="mulai">
            <div className="panel-head"><h2>Mulai cepat</h2></div>
            <ol className="apidoc-steps">
              <li><b>Buat kunci API.</b> Di <Link href="/settings?tab=api">Settings › Kunci API</Link>, isi nama sistem dan scope yang dibutuhkan (lihat daftar scope di bawah), lalu salin kunci <code>pi_…</code>. Kunci hanya tampil sekali.</li>
              <li><b>Simpan di server Anda</b> sebagai variabel lingkungan, misalnya <code>PI_KEY</code>. Jangan taruh di kode browser atau aplikasi mobile.</li>
              <li><b>Panggil endpoint pertama.</b> <code>/data/v1/connections</code> memberi daftar toko beserta <code>connection_id</code> yang dipakai endpoint lain.</li>
            </ol>
            <Code samples={QUICK} label="Contoh panggilan pertama" />
          </section>

          <section className="panel" id="auth">
            <div className="panel-head"><h2>Autentikasi &amp; keamanan</h2></div>
            <ul className="apidoc-list">
              <li>Kirim kunci di header <code>x-api-key: pi_…</code> pada setiap permintaan REST. Untuk MCP pakai <code>Authorization: Bearer pi_…</code>.</li>
              <li>Setiap kunci punya <b>scope</b>. Endpoint menolak (<code>401</code>) bila kunci tidak punya scope endpoint itu. Berikan scope seminimal mungkin.</li>
              <li>Panggil dari <b>server</b>. Kunci yang bocor ke browser bisa dipakai siapa pun; cabut dan buat ulang di Settings bila itu terjadi.</li>
              <li>Scope bertanda <span className="tag bad">data sensitif</span> berisi data pribadi atau keuangan. Hanya untuk sistem yang disetujui pemilik data; patuhi UU PDP.</li>
            </ul>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Scope</th><th>Isi</th></tr></thead>
                <tbody>
                  {scopes.map((s) => (
                    <tr key={s.scope}>
                      <td className="nowrap"><code>{s.scope}</code></td>
                      <td>{s.title}{s.sensitive ? <> <span className="tag bad">data sensitif</span></> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" id="konvensi">
            <div className="panel-head"><h2>Konvensi &amp; error</h2></div>
            <div className="apidoc-two">
              <ul className="apidoc-list">
                <li><b>Tanggal</b>: <code>YYYY-MM-DD</code>, zona WIB (UTC+7), <code>from</code> dan <code>to</code> inklusif.</li>
                <li><b>Mata uang</b>: IDR. Pengecualian: <code>/video/overview</code> dalam USD seperti dari TikTok (kurs di <code>/fx</code>).</li>
                <li><b>Paging</b>: <code>limit</code> + <code>offset</code>. Ulangi dengan <code>offset</code> bertambah sampai jumlah baris &lt; <code>limit</code>.</li>
                <li><b>GMV</b>: gross tidak pernah dikurangi; batal dan refund terpisah. Net = GMV − batal − refund.</li>
                <li><b>Kesegaran</b>: data sinkron tiap menit sampai tiap jam tergantung sumber; cek <code>/sync-status</code>. Angka 1–3 hari terakhir bisa terkoreksi marketplace.</li>
                <li><b>Respons</b>: sukses <code>{'{ "data": … }'}</code>, daftar ber-paging menambah <code>count</code>/<code>limit</code>/<code>offset</code>; gagal <code>{'{ "error": "pesan" }'}</code>.</li>
              </ul>
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Status</th><th>Arti &amp; tindakan</th></tr></thead>
                  <tbody>
                    <tr><td className="num">200</td><td>Berhasil</td></tr>
                    <tr><td className="num">400</td><td>Parameter tidak valid. Cek format tanggal, rentang maksimal, dan parameter wajib.</td></tr>
                    <tr><td className="num">401</td><td>Kunci tidak ada, salah, nonaktif, atau tidak punya scope. Cek header dan scope kunci.</td></tr>
                    <tr><td className="num">404</td><td>Endpoint tidak ada. Cek ejaan path.</td></tr>
                    <tr><td className="num">405</td><td>Metode selain <code>GET</code>.</td></tr>
                    <tr><td className="num">409</td><td>Konfigurasi koneksi belum lengkap (mis. toko belum diotorisasi).</td></tr>
                    <tr><td className="num">500</td><td>Gagal membaca data. Coba lagi; bila berulang hubungi admin Pusat Integrasi.</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
            <h3 className="apidoc-h3">Contoh paging</h3>
            <Code samples={PAGING} label="Contoh paging" />
          </section>

          {GROUPS.map((g) => (
            <section key={g.scope} className="panel" id={anchor(g.scope)}>
              <div className="panel-head">
                <h2>{g.title}</h2>
                <p><code>{g.scope}</code>{g.sensitive ? <> <span className="tag bad">data sensitif</span></> : null}</p>
              </div>
              <p className="small muted apidoc-gdesc">{g.desc}</p>
              <div className="apidoc-eps">
                {g.endpoints.map((e) => (
                  <article key={e.path} className="apidoc-ep">
                    <div className="apidoc-ep-head"><span className="apidoc-method">GET</span><code className="apidoc-path">{e.path}</code></div>
                    <p>{e.desc}</p>
                    {e.params?.length ? (
                      <table className="apidoc-params">
                        <tbody>
                          {e.params.map((p) => (
                            <tr key={p.name}><td><code>{p.name}</code></td><td>{p.req ? <span className="tag warn">wajib</span> : <span className="tag">opsional</span>}</td><td>{p.desc}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="small muted">Tanpa parameter.</p>}
                    {e.note ? <p className="small apidoc-note">{e.note}</p> : null}
                  </article>
                ))}
              </div>
            </section>
          ))}

          <section className="panel" id="mcp">
            <div className="panel-head"><h2>Server MCP untuk AI</h2><p><code>{BASE}/api/mcp</code></p></div>
            <p>Aplikasi AI memanggil alat siap pakai yang memakai perhitungan sama dengan dashboard. Semua alat hanya membaca, dan setiap panggilan tercatat (klien, alat, argumen).</p>
            <ul className="apidoc-list">
              <li>Kunci wajib punya <code>mcp:read</code>. Tambahan: <code>buyers:read</code> (data pribadi pembeli), <code>finance:read</code> (keuangan), <code>hr:read</code> (komisi &amp; kehadiran), <code>wild:read</code> (Wild Series).</li>
              <li>Tabel akun, sesi, kunci API, koneksi marketplace, Vault, dan log API mentah tidak pernah terjangkau.</li>
              <li>Data yang dibaca AI ikut terkirim ke penyedia model aplikasi tersebut (Anthropic, OpenAI, dll.).</li>
            </ul>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Alat</th><th>Scope</th><th>Isi</th></tr></thead>
                <tbody>{MCP_TOOLS.map(([n, s, d]) => <tr key={n}><td className="nowrap"><code>{n}</code></td><td className="nowrap"><code>{s}</code></td><td>{d}</td></tr>)}</tbody>
              </table>
            </div>
            <h3 className="apidoc-h3">Menyambungkan aplikasi AI</h3>
            <Code samples={MCP_CLIENTS} label="Konfigurasi klien MCP" />
            <p className="small muted">Aplikasi web ChatGPT dan claude.ai (konektor kustom) memerlukan login OAuth, belum tersedia.</p>
          </section>
        </div>
      </div>
    </>
  );
}
