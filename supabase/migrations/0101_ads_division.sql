-- Divisi Ads (14 Des 2026): Bagus sebagai PIC Ads, bersama Zahara (leader Marketplace) mengisi Target Ads.
-- Modul: Ringkasan, Ads (Performa + Target Ads), dan Promosi & Campaign (promo & campaign terkait iklan).
-- Leader divisi ini bisa mengubah Target Ads (canEditModule = leader divisi yang memegang modul).
insert into public.divisions (key, name, sort) values ('ads', 'Ads', 7)
on conflict (key) do update set name = excluded.name, sort = excluded.sort;

insert into public.division_modules (division, module)
select 'ads', m from unnest(array['ringkasan', 'ads', 'promo']) m
on conflict do nothing;
