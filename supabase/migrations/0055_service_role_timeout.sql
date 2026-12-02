-- Dashboard membaca lewat service role. Rentang panjang (mis. 90 hari video) bisa 5–6 dtk; batas 8 dtk bawaan terlalu mepet.
alter role service_role set statement_timeout = '25s';
notify pgrst, 'reload config';
