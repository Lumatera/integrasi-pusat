-- Perbaikan: penanda samaran dihitung dari nilai yang tidak kosong; nilai samaran boleh mengisi baris yang masih kosong.
create or replace function public.upsert_order_buyers(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  with src as (
    select * from jsonb_to_recordset(p_rows) as r(
      platform text, connection_id uuid, order_id text, buyer_user_id text, buyer_username text, buyer_email text,
      recipient_name text, recipient_phone text, full_address text, district text, city text, province text,
      region text, zipcode text, recipient_raw jsonb)
  )
  insert into public.order_buyer_details as d (
    platform, connection_id, order_id, buyer_user_id, buyer_username, buyer_email, recipient_name, recipient_phone,
    full_address, district, city, province, region, zipcode, recipient_raw, name_masked, phone_masked)
  select platform, connection_id, order_id, nullif(buyer_user_id, ''), nullif(buyer_username, ''), nullif(buyer_email, ''),
    nullif(recipient_name, ''), nullif(recipient_phone, ''), nullif(full_address, ''), nullif(district, ''), nullif(city, ''),
    nullif(province, ''), nullif(region, ''), nullif(zipcode, ''), recipient_raw,
    nullif(recipient_name, '') like '%*%', nullif(recipient_phone, '') like '%*%'
  from src where order_id is not null and order_id <> ''
  on conflict (platform, connection_id, order_id) do update set
    buyer_user_id = coalesce(excluded.buyer_user_id, d.buyer_user_id),
    buyer_username = coalesce(excluded.buyer_username, d.buyer_username),
    buyer_email = case when excluded.buyer_email is null or (excluded.buyer_email like '%*%' and d.buyer_email not like '%*%') then d.buyer_email else excluded.buyer_email end,
    recipient_name = case when excluded.recipient_name is null or (excluded.name_masked and d.recipient_name is not null and not coalesce(d.name_masked, true)) then d.recipient_name else excluded.recipient_name end,
    recipient_phone = case when excluded.recipient_phone is null or (excluded.phone_masked and d.recipient_phone is not null and not coalesce(d.phone_masked, true)) then d.recipient_phone else excluded.recipient_phone end,
    full_address = case when excluded.full_address is null or (excluded.full_address like '%*%' and d.full_address not like '%*%') then d.full_address else excluded.full_address end,
    district = coalesce(excluded.district, d.district),
    city = coalesce(excluded.city, d.city),
    province = coalesce(excluded.province, d.province),
    region = coalesce(excluded.region, d.region),
    zipcode = coalesce(excluded.zipcode, d.zipcode),
    recipient_raw = case when excluded.phone_masked and not coalesce(d.phone_masked, true) then d.recipient_raw else coalesce(excluded.recipient_raw, d.recipient_raw) end,
    name_masked = case when excluded.recipient_name is null or (excluded.name_masked and d.recipient_name is not null and not coalesce(d.name_masked, true)) then d.name_masked else excluded.name_masked end,
    phone_masked = case when excluded.recipient_phone is null or (excluded.phone_masked and d.recipient_phone is not null and not coalesce(d.phone_masked, true)) then d.phone_masked else excluded.phone_masked end,
    updated_at = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.upsert_order_buyers(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_order_buyers(jsonb) to service_role;

update public.order_buyer_details set name_masked = null where recipient_name is null;
update public.order_buyer_details set phone_masked = null where recipient_phone is null;
