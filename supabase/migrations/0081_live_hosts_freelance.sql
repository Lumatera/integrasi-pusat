-- Tipe kerja host: Full-Time & Freelance masuk perhitungan komisi; Part-Time tidak (diputuskan pemilik 8 Des 2026).
-- Host Part-Time lama yang sebenarnya Freelance dipindah: FARAH, TIAAA. Part-Time: ELSEE, SERLY.
alter table public.live_hosts drop constraint if exists live_hosts_work_type_check;
alter table public.live_hosts add constraint live_hosts_work_type_check check (work_type in ('full_time', 'freelance', 'part_time'));

update public.live_hosts set work_type = 'freelance', updated_at = now() where code in ('FARAH', 'TIAAA');
update public.live_hosts set work_type = 'part_time', updated_at = now() where code in ('ELSEE', 'SERLY');
-- PART_TIME = slot terbuka buatan sistem (bukan orang): kembalikan nama aslinya.
update public.live_hosts set name = 'Part time (open shift)', updated_at = now() where code = 'PART_TIME';
