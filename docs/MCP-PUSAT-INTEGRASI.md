# Server MCP Pusat Integrasi

Penghubung data Pusat Integrasi untuk aplikasi AI (Hermes, Claude, ChatGPT, dan klien MCP lain) untuk analisis data.
Hanya membaca; tidak ada alat yang mengubah data.

- **URL:** `https://integrasi-pusat.vercel.app/api/mcp` (Streamable HTTP, stateless)
- **Autentikasi (dua cara):**
  - Kunci `pi_…` di header `Authorization: Bearer`, untuk Hermes, Claude Code, Claude Desktop, dan API. Kunci dibuat di **Settings › Sistem konsumer** (tabel `api_clients`) dan tampil sekali saat dibuat. Satu kunci per aplikasi AI.
  - OAuth 2.1, untuk ChatGPT dan claude.ai di web. Pengguna masuk dengan akun Pusat Integrasi dan menyetujui akses. Untuk sementara hanya akun akses penuh, CEO, dan leader divisi (`scopesFor` di `src/lib/mcp/oauth.ts`). Scope diturunkan dari peran akun dan dicek ulang di setiap panggilan.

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
| `traffic_toko` | Traffic & konversi per jam Shopee/TikTok, dua tanggal sampai jam yang sama (`mp_traffic_hourly`) |
| `traffic_produk` | TikTok: impresi, page views, CTR, CVR per produk (harian). Shopee: page views & unit per produk (per jam) |
| `listing_promo` | Status listing, stok marketplace, harga per SKU + voucher/diskon/kampanye yang berjalan |
| `laporan_channel` | Laporan mingguan per marketplace: total + kontribusi channel (live, video, affiliate, sisa), dibanding periode sebelumnya |
| `laporan_kreator` | Laporan mingguan kreator affiliate: top GMV/order/traffic/konversi, traffic tanpa penjualan |
| `laporan_konten` | Laporan mingguan video (brand/affiliate) dan sesi live per host |
| `laporan_iklan_campaign` | Laporan mingguan iklan per campaign dan per jenis, ROAS terbaik/terendah |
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
- **Aplikasi ChatGPT / claude.ai (konektor kustom di web):** tambahkan konektor dengan URL `https://integrasi-pusat.vercel.app/api/mcp` dan autentikasi OAuth. Aplikasi mendaftar sendiri (`/oauth/register`), lalu membuka halaman persetujuan `/oauth/authorize`: masuk, lalu pilih **Izinkan**. Redirect hanya diterima ke `chatgpt.com`, `chat.openai.com`, `claude.ai`, `claude.com`, atau localhost (`REDIRECT_HOSTS`), dan halaman persetujuan menampilkan host tujuan. Token akses berlaku 1 jam, refresh token 30 hari (dirotasi; dipakai ulang = semua token dicabut).

## Batas data marketplace (hasil probe API, 16 Des 2026)

| Kebutuhan | Shopee | TikTok Shop |
|---|---|---|
| Pengunjung toko | Tidak ada di Open API (hanya Seller Centre) | Ada per jam (`tiktok_live_hourly.visitors`) |
| Page views | Per produk, dari selisih `views` kumulatif `get_item_extra_info` yang disnapshot tiap jam | Per produk (analytics 202509) dan total toko |
| Klik / impresi / CTR | Hanya untuk iklan (data Ads) | Toko per jam + per produk (top 40 GMV) |
| Listing aktif, stok, harga | `get_item_list` + `get_item_base_info` + `get_model_list` | `products/search` 202502 |
| Voucher & promo | `voucher/discount/flash_sale/bundle/add_on` (tiap 3 jam) | `activities` + `coupons` (tiap 3 jam) |

Sinkronisasi: `/internal/traffic-sync` di Edge Function, tiap jam lewat pg_cron (`traffic-sync`). Performa produk TikTok diambil sekali sehari setelah 09.00 WIB untuk H-1 dan H-2.

Catatan Shopee: counter `views` dari API tidak real-time (16–17 Des 2026 tidak bergerak sama sekali selama 18 jam). Sejak migrasi 0122, jam tanpa pergerakan views tampil `page_views = null` (belum tersedia), bukan 0.
