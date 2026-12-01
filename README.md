# Pusat Integrasi

Pusat integrasi toko marketplace. Menghubungkan Shopee dan TikTok Shop, menarik data dalam scope yang disetujui, dan menyalurkannya ke sistem lain lewat API.

Arsitektur, status, dan kriteria selesai ada di `BRIEF_pusat_integrasi.md`.

## Struktur

```
public/                 halaman statis (Vercel)
  index.html            beranda
  privacy.html          Kebijakan Privasi
  terms.html            Syarat Layanan
  support.html          Dukungan
  admin/index.html      dashboard admin (login email magic link)
supabase/
  migrations/0001_init.sql            skema, RLS, helper Vault
  functions/integrasi/index.ts        Edge Function: admin, callback Shopee, /data/v1
vercel.json             rewrite ke Edge Function
```

## Status

| Bagian | Status |
|---|---|
| Skema, RLS, helper Vault (`0001_init.sql`) | Ditulis. Belum diterapkan ulang oleh repo ini. |
| Edge Function `integrasi` | Ditulis. Belum di-deploy ulang dari repo ini. |
| Halaman publik dan dashboard admin | Ditulis. Sintaks JavaScript sudah diperiksa. Belum diuji di browser. |
| Otorisasi Shopee sandbox | Belum diuji end-to-end. |
| Refresh token otomatis (`pg_cron`) | Belum dibuat. |
| Sinkronisasi data, webhook, endpoint data per resource | Belum dibuat. |
| TikTok Shop | Belum dibuat. |

## Langkah pertama setelah clone

1. Jangan commit file `.env`. Berikut variabel yang dibutuhkan Edge Function, diset di Supabase (bukan di repo):
   - `PUBLIC_BASE_URL`: domain HTTPS Vercel, tanpa garis miring di akhir.
   - `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY`: sudah tersedia otomatis di Edge Function.
2. Tambahkan email admin:
   ```sql
   insert into public.admin_emails (email) values ('email-admin@perusahaan.id');
   ```
3. Di Supabase Auth, atur Site URL ke domain Vercel dan tambahkan `{domain}/admin/` ke Redirect URLs.
4. Daftarkan Redirect URL Shopee: `https://{domain}/shopee/callback`. Alamat ini harus sama persis dengan yang dikirim backend.

## Catatan

- Callback Shopee mengarahkan ke `/admin/?connected=...` setelah berhasil. Versi awal di brief mengarah ke `/ui` yang tidak ada.
- `state` dikirim sebagai query di Redirect URL. Shopee mengembalikannya di callback dengan syarat ini benar-benar terjadi. Belum diverifikasi di sandbox. Kalau tidak, validasi perlu diganti.
- Endpoint token Shopee dan format respons (`access_token`, `refresh_token`, `expire_in` di level atas) mengikuti pola yang sudah berjalan di prototipe Flask. Prototipe itu sudah berhasil menarik data dari toko live.
- Kunci API untuk sistem lain hanya disimpan sebagai hash SHA-256 dan ditampilkan sekali saat dibuat.
