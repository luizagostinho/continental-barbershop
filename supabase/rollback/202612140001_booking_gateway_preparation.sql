-- Manual rollback for migration 202612140001_booking_gateway_preparation.sql.
-- Run this entire file in one SQL session. BEGIN/COMMIT makes any failed
-- preflight or dependency check roll back the whole operation.
-- It restores only the two repository-versioned pre-preparation function
-- bodies. It intentionally does not restore/regrant anon, authenticated, or
-- PUBLIC function ACLs; a later permission cutover is not reversed here.
-- Remove BOOKING_DATABASE_URL from deployed application configuration and
-- ensure all gateway sessions have drained before running this rollback.
-- Supabase's migration history must be repaired separately before a rerun.

begin;

do $rollback_preflight$
declare
  v_role_oid oid;
  v_current_db_oid oid;
  v_available pg_catalog.pg_proc%rowtype;
  v_create pg_catalog.pg_proc%rowtype;
  v_expected_available text := $expected_available$
declare
  v_duration integer;
  v_open time;
  v_close time;
  v_local_now timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if p_date is null or p_service_id is null or char_length(p_service_id) > 100
    or p_barber_id is null or char_length(p_barber_id) > 100
    or p_date < v_local_now::date or p_date > v_local_now::date + 60 then
    return;
  end if;

  select duration_minutes into v_duration from public.services where id = p_service_id and active;
  if not found then return; end if;
  if not exists (select 1 from public.barbers where id = p_barber_id and active) then return; end if;

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = extract(dow from p_date)::smallint and is_open;
  if not found then return; end if;

  return query
  select to_char(g.slot_at, 'HH24:MI')
  from pg_catalog.generate_series(
    p_date + v_open,
    p_date + v_close - pg_catalog.make_interval(mins => v_duration),
    interval '30 minutes'
  ) as g(slot_at)
  where g.slot_at > v_local_now
    and not exists (
      select 1 from public.bookings b
      where b.barber_id = p_barber_id and b.appointment_date = p_date
        and b.status in ('pending', 'confirmed')
        and tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && tsrange(p_date + b.start_time, p_date + b.end_time, '[)')
    )
    and not exists (
      select 1 from public.fixed_appointments f
      where f.active and f.barber_id = p_barber_id
        and f.weekday = extract(dow from p_date)::smallint
        and tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && tsrange(p_date + f.start_time,
                       p_date + f.start_time + pg_catalog.make_interval(mins => f.duration_minutes), '[)')
    )
  order by g.slot_at;
end;
$expected_available$;
  v_expected_create text := $expected_create$
declare
  v_name text;
  v_phone text;
  v_client_id uuid;
  v_duration integer;
  v_booking_id uuid;
begin
  -- Match the current form's 100-character name limit. Bound raw phone text
  -- before regexp_replace while allowing common international formatting.
  if p_client_name is null or char_length(p_client_name) > 100 then
    raise exception using message = 'INVALID_NAME', errcode = '22023';
  end if;
  if p_client_phone is null or char_length(p_client_phone) > 32 then
    raise exception using message = 'INVALID_PHONE', errcode = '22023';
  end if;
  if p_service_id is null or char_length(p_service_id) = 0 or char_length(p_service_id) > 100
    or p_barber_id is null or char_length(p_barber_id) = 0 or char_length(p_barber_id) > 100 then
    raise exception using message = 'SERVICE_UNAVAILABLE', errcode = 'P0001';
  end if;
  if p_start_time is null or extract(second from p_start_time) <> 0 then
    raise exception using message = 'INVALID_TIME', errcode = '22023';
  end if;

  v_name := btrim(p_client_name);
  v_phone := regexp_replace(p_client_phone, '[^0-9]', '', 'g');

  if char_length(v_name) < 2 then
    raise exception using message = 'INVALID_NAME', errcode = '22023';
  end if;
  if char_length(v_phone) not between 10 and 13 then
    raise exception using message = 'INVALID_PHONE', errcode = '22023';
  end if;

  select duration_minutes into v_duration
  from public.services where id = p_service_id and active;
  if not found then
    raise exception using message = 'SERVICE_UNAVAILABLE', errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.available_booking_slots(p_date, p_service_id, p_barber_id) s
    where s.slot_time = to_char(p_start_time, 'HH24:MI')
  ) then
    raise exception using message = 'SLOT_UNAVAILABLE', errcode = 'P0001';
  end if;

  insert into public.clients (full_name, phone)
  values (v_name, v_phone)
  on conflict (phone) do nothing;

  select id into v_client_id from public.clients where phone = v_phone;

  insert into public.bookings (client_id, service_id, barber_id, appointment_date, start_time, end_time, duration_minutes)
  values (v_client_id, p_service_id, p_barber_id, p_date, p_start_time, p_start_time + pg_catalog.make_interval(mins => v_duration), v_duration)
  returning id into v_booking_id;

  return v_booking_id;
end;
$expected_create$;
begin
  select oid into v_role_oid
  from pg_catalog.pg_roles
  where rolname = 'booking_gateway' and not rolcanlogin;
  if not found then
    raise exception 'booking_gateway is missing or still has LOGIN; disable it and inspect before rollback';
  end if;

  if exists (
    select 1 from pg_catalog.pg_stat_activity
    where usename = 'booking_gateway'
  ) then
    raise exception 'booking_gateway still has active database sessions';
  end if;

  if exists (
    select 1 from pg_catalog.pg_auth_members m
    join pg_catalog.pg_roles r on r.oid = m.member or r.oid = m.roleid
    where r.rolname = 'booking_gateway'
  ) then
    raise exception 'booking_gateway has role memberships; inspect before rollback';
  end if;

  select oid into strict v_current_db_oid
  from pg_catalog.pg_database
  where datname = current_database();

  if exists (
    select 1 from pg_catalog.pg_shdepend d
    where d.refclassid = 'pg_catalog.pg_authid'::regclass
      and d.refobjid = v_role_oid
      and d.deptype = 'o'
  ) then
    raise exception 'booking_gateway owns database objects; refusing to remove or reassign them';
  end if;

  if exists (
    select 1 from pg_catalog.pg_shdepend d
    where d.refclassid = 'pg_catalog.pg_authid'::regclass
      and d.refobjid = v_role_oid
      and d.dbid <> 0
      and d.dbid <> v_current_db_oid
  ) then
    raise exception 'booking_gateway has dependencies in another database; clean them up there first';
  end if;

  -- Ownership and ACL dependencies are handled below. Any other dependency
  -- (for example, a policy or an object definition referring to this role)
  -- must be reviewed manually instead of being silently removed.
  if exists (
    select 1 from pg_catalog.pg_shdepend d
    where d.refclassid = 'pg_catalog.pg_authid'::regclass
      and d.refobjid = v_role_oid
      and d.dbid in (0, v_current_db_oid)
      and d.deptype not in ('a', 'o')
  ) then
    raise exception 'booking_gateway has non-ACL dependencies; inspect them before rollback';
  end if;

  if to_regprocedure('public.available_booking_slots(date,text,text)') is null
    or to_regprocedure('public.create_barber_booking(text,text,text,text,date,time)') is null then
    raise exception 'A booking RPC is missing; refusing to restore unknown function state';
  end if;

  select * into strict v_available
  from pg_catalog.pg_proc
  where oid = to_regprocedure('public.available_booking_slots(date,text,text)');

  if v_available.prosrc is distinct from v_expected_available
    and replace(v_available.prosrc, E'\r\n', E'\n') is distinct from replace(v_expected_available, E'\r\n', E'\n') then
    raise exception 'available_booking_slots differs from the preparation migration; compare live definition before rollback';
  end if;

  select * into strict v_create
  from pg_catalog.pg_proc
  where oid = to_regprocedure('public.create_barber_booking(text,text,text,text,date,time)');

  if v_create.prosrc is distinct from v_expected_create
    and replace(v_create.prosrc, E'\r\n', E'\n') is distinct from replace(v_expected_create, E'\r\n', E'\n') then
    raise exception 'create_barber_booking differs from the preparation migration; compare live definition before rollback';
  end if;

  if v_available.proowner <> (select oid from pg_catalog.pg_roles where rolname = 'postgres')
    or not v_available.prosecdef
    or v_available.proconfig is distinct from array['search_path=""']::text[]
    or v_available.prolang <> (select oid from pg_catalog.pg_language where lanname = 'plpgsql')
    or v_available.provolatile <> 's'
    or not v_available.proretset
    or v_available.prorettype <> 'record'::regtype then
    raise exception 'available_booking_slots attributes differ from the expected migration state';
  end if;

  if v_create.proowner <> (select oid from pg_catalog.pg_roles where rolname = 'postgres')
    or not v_create.prosecdef
    or v_create.proconfig is distinct from array['search_path=""']::text[]
    or v_create.prolang <> (select oid from pg_catalog.pg_language where lanname = 'plpgsql')
    or v_create.provolatile <> 'v'
    or v_create.proretset
    or v_create.prorettype <> 'uuid'::regtype then
    raise exception 'create_barber_booking attributes differ from the expected migration state';
  end if;
end;
$rollback_preflight$;

create or replace function public.available_booking_slots(
  p_date date,
  p_service_id text,
  p_barber_id text
)
returns table (slot_time text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_duration integer;
  v_open time;
  v_close time;
  v_local_now timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if p_date < v_local_now::date or p_date > v_local_now::date + 60 then return; end if;

  select duration_minutes into v_duration from public.services where id = p_service_id and active;
  if not found then return; end if;
  if not exists (select 1 from public.barbers where id = p_barber_id and active) then return; end if;

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = extract(dow from p_date)::smallint and is_open;
  if not found then return; end if;

  return query
  select to_char(g.slot_at, 'HH24:MI')
  from pg_catalog.generate_series(
    p_date + v_open,
    p_date + v_close - pg_catalog.make_interval(mins => v_duration),
    interval '30 minutes'
  ) as g(slot_at)
  where g.slot_at > v_local_now
    and not exists (
      select 1 from public.bookings b
      where b.barber_id = p_barber_id and b.appointment_date = p_date
        and b.status in ('pending', 'confirmed')
        and tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && tsrange(p_date + b.start_time, p_date + b.end_time, '[)')
    )
    and not exists (
      select 1 from public.fixed_appointments f
      where f.active and f.barber_id = p_barber_id
        and f.weekday = extract(dow from p_date)::smallint
        and tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && tsrange(p_date + f.start_time,
                       p_date + f.start_time + pg_catalog.make_interval(mins => f.duration_minutes), '[)')
    )
  order by g.slot_at;
end;
$$;

create or replace function public.create_barber_booking(
  p_client_name text,
  p_client_phone text,
  p_service_id text,
  p_barber_id text,
  p_date date,
  p_start_time time
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_client_name, ''));
  v_phone text := regexp_replace(coalesce(p_client_phone, ''), '[^0-9]', '', 'g');
  v_client_id uuid;
  v_duration integer;
  v_booking_id uuid;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception using message = 'INVALID_NAME', errcode = '22023';
  end if;
  if char_length(v_phone) not between 10 and 13 then
    raise exception using message = 'INVALID_PHONE', errcode = '22023';
  end if;

  select duration_minutes into v_duration
  from public.services where id = p_service_id and active;
  if not found then
    raise exception using message = 'SERVICE_UNAVAILABLE', errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.available_booking_slots(p_date, p_service_id, p_barber_id) s
    where s.slot_time = to_char(p_start_time, 'HH24:MI')
  ) then
    raise exception using message = 'SLOT_UNAVAILABLE', errcode = 'P0001';
  end if;

  insert into public.clients (full_name, phone)
  values (v_name, v_phone)
  on conflict (phone) do nothing;

  select id into v_client_id from public.clients where phone = v_phone;

  insert into public.bookings (client_id, service_id, barber_id, appointment_date, start_time, end_time, duration_minutes)
  values (v_client_id, p_service_id, p_barber_id, p_date, p_start_time, p_start_time + pg_catalog.make_interval(mins => v_duration), v_duration)
  returning id into v_booking_id;

  return v_booking_id;
end;
$$;

-- CREATE OR REPLACE preserves the RPC ACLs. Revoke only this role's access;
-- PUBLIC, anon, authenticated, and all other roles are intentionally untouched.
revoke execute on function public.create_barber_booking(text,text,text,text,date,time)
  from booking_gateway;
revoke execute on function public.available_booking_slots(date,text,text)
  from booking_gateway;
revoke all on schema public from booking_gateway;
do $revoke_connect$
begin
  execute format('revoke all privileges on database %I from booking_gateway', current_database());
end;
$revoke_connect$;

-- DROP OWNED also removes residual ACL grants to this role on columns, tables,
-- views, sequences, routines, types, and other objects, including database-
-- level ACLs. The preflight proved there are no owned objects and no unexplained
-- dependencies; RESTRICT ensures any remaining dependency aborts the transaction.
drop owned by booking_gateway restrict;
drop role booking_gateway;

commit;
