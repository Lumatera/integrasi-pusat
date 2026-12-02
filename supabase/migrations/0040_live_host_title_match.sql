-- Host dari judul: kata pertama di judul yang cocok dengan host/alias terdaftar ("W/ TYASS", "W / TYASS", "VOL.7 / TYASS").
-- Bila tidak ada yang cocok, kata setelah "/" terakhir ditampilkan sebagai nama terdeteksi (calon host baru), tidak ditebak.
create or replace function public.live_host_from_title(p_title text) returns text language sql stable set search_path = public as $$
  select live_host_code(w) from regexp_split_to_table(upper(coalesce(p_title, '')), '[^A-Z0-9_]+') with ordinality t(w, i)
  where length(w) >= 3 and live_host_code(w) is not null order by i limit 1
$$;

create or replace view public.live_sessions_host as
select s.*, coalesce(m.host_code, t.code) host_code,
  case when m.host_code is not null then m.source when t.code is not null then 'judul' end host_source,
  case when m.host_code is null and t.code is null then (regexp_match(upper(coalesce(s.title, '')), '/\s*([A-Z0-9_]{3,20})\s*$'))[1] end host_detected
from public.live_sessions s
left join public.live_session_host m on m.platform = s.platform and m.session_id = s.session_id
left join lateral (select live_host_from_title(s.title) code) t on true
where s.host_type = 'toko';
alter view public.live_sessions_host set (security_invoker = true);
