# Server MCP Pusat Integrasi

Penghubung data Pusat Integrasi untuk aplikasi AI (Hermes, Claude, ChatGPT, dan klien MCP lain) untuk analisis data.
Hanya membaca; tidak ada alat yang mengubah data.

- **URL:** `https://integrasi-pusat.vercel.app/api/mcp` (Streamable HTTP, stateless)
- **Autentikasi:** header `Authorization: Bearer <kunci pi_…>`
- **Kunci:** dibuat di **Settings › Sistem konsumer** (tabel `api_clients`), tampil sekali saat dibuat. Satu kunci per aplikasi AI.

## Scope kunci

| Scope | Membuka |
|---|---|
| `mcp:read` (wajib) | Alat analisis + tabel analitik semua modul (tanpa data pribadi, keuangan, kompensasi, Wild Series) |
| `buyers:read` | Tabel berisi data pribadi: `order_buyer_details`, `wa_orders`, `wa_chats`, `tiktok_returns` |
| `finance:read` | Alat `keuangan` + tabel `fin_tiktok_statements`, `fin_tiktok_withdrawals`, `tiktok_finance` |
| `hr:read` | Alat `komisi_crm` + tabel `live_attendance` |
| `wild:read` | Tabel Wild Series (`ws_*`) |

Tabel akun admin, sesi, kunci API, koneksi marketplace, Vault, `sync_state`, dan log API mentah tidak pernah terjangkau.
Setiap pemanggilan alat dicatat di `ops_action_log` (`action = 'mcp_tool'`, berisi nama klien, alat, argumen).
Catatan privasi: data yang dibaca AI ikut terkirim ke penyedia model yang dipakai aplikasi tersebut.

## Alat

| Alat | Isi |
|---|---|
| `ringkasan_bisnis` | Ringkasan lintas modul vs periode sebelumnya (`dash_overview`) |
| `penjualan_toko` | GMV, cancel, refund, net revenue, margin, harian & per platform (`dash_shop`) |
| `produk_teratas` | Produk terlaris per seller SKU + HPP (`shop_top_products`) |
| `performa_live` | Dashboard live, per host bila `host` diisi |
| `performa_video` | Video TikTok & Shopee; detail satu video bila `video_id` diisi |
| `shopee_video_insight` | Data API Shopee Video: ringkasan, tren, demografi, video & produk teratas |
| `performa_iklan` | Spend, GMV iklan, ROAS, kampanye |
| `kol_affiliate` | Affiliate & KOL; detail kreator bila `kreator` diisi |
| `keuangan` | Settlement, penarikan, pesanan belum settle |
| `komisi_crm` | Komisi CS per bulan (memakai salinan terkunci bila ada) |
| `kesehatan_data` | Kesegaran data & status sinkronisasi (tanpa teks error internal) |
| `daftar_tabel` | Tabel yang boleh dibaca sesuai scope + kolomnya |
| `ambil_data` | Baris dari tabel yang diizinkan: kolom, filter, urutan, maks 500 baris |

Semua tanggal `YYYY-MM-DD` (WIB), default 30 hari terakhir. Platform: `all`, `shopee`, `tiktok_shop`, `whatsapp`.

## Menyambungkan klien

### Hermes
Entri sudah ada di `~/.hermes/config.yaml`:
```yaml
mcp_servers:
  pusat_integrasi:
    url: https://integrasi-pusat.vercel.app/api/mcp
    headers:
      Authorization: "Bearer ${PUSAT_INTEGRASI_MCP_KEY}"
```
Tambahkan kunci ke `~/.hermes/.env`: `PUSAT_INTEGRASI_MCP_KEY=pi_…`, lalu mulai ulang Hermes (`hermes gateway restart` atau sesi baru).

### Claude Code
```bash
claude mcp add --transport http pusat-integrasi https://integrasi-pusat.vercel.app/api/mcp \
  --header "Authorization: Bearer pi_…"
```

### Claude Desktop
Settings › Developer › Edit Config (`claude_desktop_config.json`):
```json
{ "mcpServers": { "pusat-integrasi": { "command": "npx",
  "args": ["-y", "mcp-remote", "https://integrasi-pusat.vercel.app/api/mcp", "--header", "Authorization: Bearer ${PI_KEY}"],
  "env": { "PI_KEY": "pi_…" } } } }
```

### ChatGPT
- **Lewat API (Responses API):** tool `{"type": "mcp", "server_label": "pusat_integrasi", "server_url": "https://integrasi-pusat.vercel.app/api/mcp", "headers": {"Authorization": "Bearer pi_…"}}`.
- **Aplikasi ChatGPT / claude.ai (konektor kustom di web):** memerlukan OAuth, belum tersedia di server ini (tahap berikutnya).
