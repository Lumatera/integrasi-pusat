-- Akun reviewer Shopee Open Platform (pengajuan app "Scentplus Video Management", Des 2026):
-- divisi khusus yang hanya boleh membuka Marketplace › Video (izin per sub-halaman "marketplace:video"),
-- tanpa Shop, Keuangan, Live, KOL, Ads, Gudang, maupun Sistem. Hanya lihat (tidak ada izin ubah).
insert into public.divisions (key, name, sort) values ('shopee_review', 'Reviewer Shopee (hanya Video)', 90)
on conflict (key) do update set name = excluded.name, sort = excluded.sort;
insert into public.division_modules (division, module) values ('shopee_review', 'marketplace:video')
on conflict do nothing;
