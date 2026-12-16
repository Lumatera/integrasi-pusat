# Rancangan: Bot Tanya-Jawab Data di Slack (app "Pusat Integrasi")

Status: rancangan, belum ada kode. Disusun 16 Des 2026 atas permintaan Azhar (Performance, Data
& Sistem), yang menanyakan apakah Pusat Integrasi bisa dipakai untuk tanya-jawab analisis data di
Slack. Menunggu diskusi dan keputusan bersama Azhar sebelum dibangun.

## Tujuan

Leader divisi dan CEO bisa bertanya soal data penjualan, live, iklan, KOL, dan stok lewat Slack,
lalu bot menjawab dengan angka dari Pusat Integrasi. Contoh pertanyaan:

- "GMV TikTok kemarin berapa, dibanding minggu lalu?"
- "Host Shopee mana yang GMV per jamnya paling rendah minggu ini?"
- "ROAS GMV Max per campaign 7 hari terakhir"
- "SKU prioritas yang stoknya di bawah 14 hari"

Dari sini, bot ikut menjalankan prinsip Learning Module: membaca data dulu, bukan menebak.

## Keputusan yang sudah diambil (16 Des)

| Hal | Keputusan |
|---|---|
| Siapa yang boleh bertanya | Leader divisi dan CEO dulu. Staff menyusul setelah stabil |
| Tempat bertanya | DM ke bot, dan @Pusat Integrasi di channel. Jawaban dibalas di thread |
| Model AI | Ditunda, rancangan dan biaya dulu (dokumen ini) |

## Alur

```
Slack (DM / @mention)
  └─► POST /api/slack/events (Next.js, Vercel)
        1. Verifikasi tanda tangan Slack (signing secret, cek timestamp ±5 menit)
        2. Balas 200 dalam 3 detik; pekerjaan lanjut di background (after())
        3. Cocokkan Slack user → admin_users lewat email
           (users.info, scope users:read.email). Tidak cocok atau bukan
           leader/CEO → tolak dengan sopan
        4. Model AI + tools (hanya baca) → memanggil fungsi dash_* yang sudah ada
        5. Jawaban dikirim ke thread (chat.postMessage) + catat di ops_bot_questions
```

## Pengaman (wajib)

- **Hanya baca.** Tools hanya membungkus RPC baca yang sudah ada (`dash_*`, `report_pareto_daily`).
  Tidak ada SQL bebas, tidak ada aksi tulis ke marketplace.
- **Akses sama dengan dashboard.** Setiap tool dicek dengan `canSeeModule` milik akun penanya.
  HPP, margin, dan nilai stok mengikuti `seesMoney`, data pembeli mengikuti `seesPii`
  (disamarkan dengan `maskPii`). CEO hanya baca.
- **Channel vs DM.** Di channel umum, angka uang sensitif (HPP/margin) tidak dijawab. Bot
  menyarankan pindah ke DM.
- **Teks dari Slack adalah data.** Pertanyaan pengguna tidak bisa mengubah aturan akses.
  Aturan ditegakkan di kode tool, bukan di prompt.
- **Batas pemakaian.** Maksimal sekitar 30 pertanyaan per orang per hari, dan batas tool call
  per pertanyaan.
- **Escape mrkdwn** di jawaban (pakai `esc()` dari `src/lib/report/pareto.ts`).
- **Log** di `ops_bot_questions` (penanya, pertanyaan, tool yang dipanggil, token, durasi, error).
  Tanpa isi data pembeli.

## Tools awal (pemetaan ke RPC yang ada)

| Tool | RPC | Modul akses |
|---|---|---|
| `penjualan_ringkas(dari, sampai, platform)` | `dash_overview` / `dash_shop` | shop |
| `laporan_pareto(tanggal)` | `report_pareto_daily` | shop (CEO, leader) |
| `live_sesi(dari, sampai, platform)` | `dash_live`, `dash_live_hosts_range` | live |
| `iklan(dari, sampai, channel)` | `dash_ads`, `dash_ads_control` | ads |
| `kol_affiliate(dari, sampai)` | `dash_kol`, `dash_kol_affiliates` | kol |
| `video(dari, sampai, platform)` | `dash_video` | video |
| `stok_sku(filter)` | `dash_gudang` / data SKU Pareto | sku (uang ikut `seesMoney`) |
| `promo(dari, sampai, divisi)` | `dash_promo` | promo |

Hasil RPC dipangkas sebelum dikirim ke model (ringkas, maksimal sekitar 50 baris) supaya token hemat.

## Pilihan teknis model

- **Rekomendasi: Messages API + tool runner, di route Vercel kita.** Tools harus memanggil
  database dengan service role di server kita. Pertanyaan Slack juga satu pertanyaan per
  thread, pendek, dan tidak butuh sandbox.
- **Alternatif: Managed Agents (Anthropic, beta).** Ini pilihan default Anthropic untuk agent:
  Anthropic menjalankan loop-nya, biaya runtime sesi ditambah token, dan riwayat sesi
  disimpan. Tools data tetap harus dijawab dari server kita, jadi untuk kasus ini Managed
  Agents lebih rumit, bukan lebih sederhana.
- **Jalur tagihan:** Vercel AI Gateway (autentikasi OIDC, tanpa kunci baru) atau API key Anthropic.

## Estimasi biaya (kasar)

Harga per 1 juta token (input / output / baca cache):

| Model | Input | Output | Cache read |
|---|---|---|---|
| Claude Opus 5.5 | $4 | $20 | $0,20 |
| Claude Sonnet 5.5 | $2 | $10 | $0,10 |
| Claude Haiku 5.5 | $0,10 | $0,50 | – |

Asumsi per pertanyaan: prompt sistem dan definisi tool sekitar 6 rb token (di-cache), 2–3 tool
call, hasil tool sekitar 10 rb token, output termasuk thinking sekitar 2,5 rb token.

| Model | Per pertanyaan | 1.500 pertanyaan/bulan* |
|---|---|---|
| Opus 5.5 | ≈ $0,10 | ≈ $150 |
| Sonnet 5.5 | ≈ $0,05 | ≈ $75 |
| Haiku 5.5 | ≈ $0,005 | ≈ $8 |

\* sekitar 10 leader/CEO × 5 pertanyaan × 30 hari. Ini estimasi, angka pasti baru ada setelah
uji coba (dari `usage` di log).

Saran: mulai dengan Sonnet 5.5 untuk uji coba leader dan CEO. Kalau ada pertanyaan analisis yang
jawabannya kurang tajam, naikkan ke Opus 5.5. Haiku terlalu lemah untuk analisis lintas tabel.

## Yang perlu disiapkan di Slack (oleh Maul)

App "Pusat Integrasi" → api.slack.com/apps:

1. **OAuth & Permissions**, tambah scope: `app_mentions:read`, `im:history`, `users:read`,
   `users:read.email` (scope yang sudah ada: `chat:write`, `im:write`). Lalu **Reinstall to Workspace**.
2. **Event Subscriptions**: Request URL `https://integrasi-pusat.vercel.app/api/slack/events`.
   Event bot: `app_mention`, `message.im`.
3. **App Home**: aktifkan "Messages Tab" supaya orang bisa DM bot.
4. **Basic Information → Signing Secret**: simpan di Vercel env `SLACK_SIGNING_SECRET`
   (jangan ditempel di chat). Token bot tetap di Vault (`slack_bot_token`).

## Urutan kerja (setelah model dipilih)

1. Route `/api/slack/events` + verifikasi tanda tangan + pemetaan user (tanpa AI, balas "halo").
2. Migrasi `ops_bot_questions` + batas pemakaian.
3. Tools baca (mulai dari penjualan, Pareto, live, iklan) + cek akses per tool + test.
4. Sambungkan model, uji di DM dengan akun Maul dan Azhar.
5. Buka untuk leader dan CEO. Evaluasi 1 minggu (akurasi, biaya, pertanyaan yang gagal).
