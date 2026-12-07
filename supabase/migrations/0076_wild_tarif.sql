-- Wild Series: tarif acuan operasional pemilik & alokasi target hak NAI (sama dengan situs lama Wild Series Control).
-- Tarif acuan 50 ml Rp250.000 / 100 ml Rp350.000 → rekap 65% = qty × tarif × hak NAI (Rp162.500 / Rp227.500 per pcs).
-- Ini acuan operasional, bukan Gross Revenue terverifikasi. Perubahan = versi parameter baru bertanggal (tidak menimpa).
insert into public.ws_params (key, product, value, value_text, effective_from, note, created_by)
select v.key, v.product, v.value, null, date '2026-06-15', v.note, 'system'
from (values
  ('harga_dasar', 'DOMW50',    250000::numeric, 'Tarif acuan operasional pemilik 50 ml (situs lama Wild Series Control)'),
  ('harga_dasar', 'SIDEFW50',  250000, 'Tarif acuan operasional pemilik 50 ml (situs lama Wild Series Control)'),
  ('harga_dasar', 'DOMW100',   350000, 'Tarif acuan operasional pemilik 100 ml (situs lama Wild Series Control)'),
  ('harga_dasar', 'SIDEFW100', 350000, 'Tarif acuan operasional pemilik 100 ml (situs lama Wild Series Control)'),
  ('nai_target_rp', 'DOMW50',    325000000, 'Alokasi target hak NAI Rp1 miliar: 32,5% (keputusan pemilik)'),
  ('nai_target_rp', 'SIDEFW50',  325000000, 'Alokasi target hak NAI Rp1 miliar: 32,5% (keputusan pemilik)'),
  ('nai_target_rp', 'DOMW100',   175000000, 'Alokasi target hak NAI Rp1 miliar: 17,5% (keputusan pemilik)'),
  ('nai_target_rp', 'SIDEFW100', 175000000, 'Alokasi target hak NAI Rp1 miliar: 17,5% (keputusan pemilik)'),
  ('nai_commitment', null, 1000000000, 'Minimum hak NAI per bulan setelah bulan evaluasi pertama · PKS Pasal 12 & 13')
) v(key, product, value, note)
where not exists (select 1 from public.ws_params p where p.key = v.key and p.product is not distinct from v.product);
