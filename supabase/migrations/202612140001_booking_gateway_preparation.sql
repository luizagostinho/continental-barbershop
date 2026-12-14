-- Booking gateway preparation only. Existing anon/authenticated/PUBLIC grants
-- are preserved; no public permission cutover happens in this migration.

do $preflight$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'booking_gateway') then
    raise exception 'booking_gateway already exists; inspect it before applying this migration';
  end if;

  if (
    select count(*)
    from (
      values
        (to_regprocedure('public.create_barber_booking(text,text,text,text,date,time)')),
        (to_regprocedure('public.available_booking_slots(date,text,text)'))
    ) as expected(function_oid)
    join pg_catalog.pg_proc p on p.oid = expected.function_oid
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
      and p.prosecdef
      and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']::text[]
  ) <> 2 then
    raise exception 'Booking RPC owner/security/search_path precondition failed';
  end if;
end;
$preflight$;

create role booking_gateway
  nologin
  noinherit
  nosuperuser
  nocreatedb
  nocreaterole
  noreplication
  nobypassrls;

alter role booking_gateway set search_path = '';

do $database_connect$
begin
  execute format('grant connect on database %I to booking_gateway', current_database());
end;
$database_connect$;
grant usage on schema public to booking_gateway;
grant execute on function public.create_barber_booking(text,text,text,text,date,time)
  to booking_gateway;
grant execute on function public.available_booking_slots(date,text,text)
  to booking_gateway;

  -- These checks use PostgreSQL's effective-privilege functions, which include
  -- direct ACLs, PUBLIC ACLs, and role memberships. The migration fails closed
  -- if the new identity can reach any other application object. Schema USAGE
  -- gates object checks: ACLs in an inaccessible schema cannot be exercised.
do $privilege_audit$
declare
  v_role_oid oid;
  v_has_parameter_access boolean := false;
  v_membership_details text;
begin
  select oid into strict v_role_oid
  from pg_catalog.pg_roles
  where rolname = 'booking_gateway';

  if exists (
    select 1
    from pg_catalog.pg_roles r
    where r.oid = v_role_oid
      and (r.rolcanlogin or r.rolsuper or r.rolinherit or r.rolcreatedb
        or r.rolcreaterole or r.rolreplication or r.rolbypassrls)
  ) then
    raise exception 'booking_gateway role attributes exceed the preparation policy';
  end if;

  select pg_catalog.string_agg(
    pg_catalog.format(
      'member=%I, granted_role=%I, grantor=%I',
      member_role.rolname,
      granted_role.rolname,
      grantor_role.rolname
    ),
    '; ' order by member_role.rolname, granted_role.rolname, grantor_role.rolname
  )
  into v_membership_details
  from pg_catalog.pg_auth_members m
  join pg_catalog.pg_roles granted_role on granted_role.oid = m.roleid
  join pg_catalog.pg_roles member_role on member_role.oid = m.member
  join pg_catalog.pg_roles grantor_role on grantor_role.oid = m.grantor
  where (m.member = v_role_oid OR m.roleid = v_role_oid)
    -- Supabase grants its administrative postgres role membership in a
    -- project role. This direction does not grant postgres privileges to
    -- booking_gateway; all other memberships involving the gateway stay blocked.
    and not (
      member_role.rolname = 'postgres'
      and granted_role.rolname = 'booking_gateway'
      and grantor_role.rolname = 'supabase_admin'
    );

  if v_membership_details is not null then
    raise exception using
      message = 'booking_gateway has a direct role membership or member',
      detail = v_membership_details;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_namespace n
    where n.nspname <> 'information_schema'
      and left(n.nspname, 3) <> 'pg_'
      and (
        (n.nspname = 'public' and (
          not has_schema_privilege(v_role_oid, n.oid, 'USAGE')
          or has_schema_privilege(v_role_oid, n.oid, 'CREATE')
        ))
        or (n.nspname <> 'public' and (
          has_schema_privilege(v_role_oid, n.oid, 'USAGE')
          or has_schema_privilege(v_role_oid, n.oid, 'CREATE')
        ))
      )
  ) then
    raise exception 'booking_gateway has schema privileges outside USAGE on public';
  end if;

  if has_database_privilege(v_role_oid, current_database(), 'CREATE') then
    raise exception 'booking_gateway has CREATE privilege on the database';
  end if;

  -- PUBLIC currently has TEMPORARY on this database. PostgreSQL has no
  -- per-role DENY that can subtract a PUBLIC grant, so allow that inherited
  -- capability without revoking the project-wide permission. Reject an ACL
  -- entry granted directly to booking_gateway; membership paths are rejected
  -- above. CONNECT is also granted directly above because the gateway needs
  -- to open a database connection.
  if exists (
    select 1
    from pg_catalog.pg_database d
    cross join lateral pg_catalog.aclexplode(
      coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))
    ) acl
    where d.datname = current_database()
      and acl.grantee = v_role_oid
      and acl.privilege_type = 'TEMPORARY'
  ) then
    raise exception 'booking_gateway has a direct TEMPORARY grant on the database';
  end if;

  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname <> 'information_schema'
      and left(n.nspname, 3) <> 'pg_'
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_schema_privilege(v_role_oid, n.oid, 'USAGE')
      and (
        has_table_privilege(v_role_oid, c.oid, 'SELECT')
        or has_table_privilege(v_role_oid, c.oid, 'INSERT')
        or has_table_privilege(v_role_oid, c.oid, 'UPDATE')
        or has_table_privilege(v_role_oid, c.oid, 'DELETE')
        or has_table_privilege(v_role_oid, c.oid, 'TRUNCATE')
        or has_table_privilege(v_role_oid, c.oid, 'REFERENCES')
        or has_table_privilege(v_role_oid, c.oid, 'TRIGGER')
        or has_any_column_privilege(v_role_oid, c.oid, 'SELECT')
        or has_any_column_privilege(v_role_oid, c.oid, 'INSERT')
        or has_any_column_privilege(v_role_oid, c.oid, 'UPDATE')
        or has_any_column_privilege(v_role_oid, c.oid, 'REFERENCES')
      )
  ) then
    raise exception 'booking_gateway has table, view, foreign-table, or column privileges';
  end if;

  if exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname <> 'information_schema'
      and left(n.nspname, 3) <> 'pg_'
      and c.relkind = 'S'
      and has_schema_privilege(v_role_oid, n.oid, 'USAGE')
      and (
        has_sequence_privilege(v_role_oid, c.oid, 'USAGE')
        or has_sequence_privilege(v_role_oid, c.oid, 'SELECT')
        or has_sequence_privilege(v_role_oid, c.oid, 'UPDATE')
      )
  ) then
    raise exception 'booking_gateway has sequence privileges';
  end if;

  if exists (
    select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname <> 'information_schema'
      and left(n.nspname, 3) <> 'pg_'
      and has_schema_privilege(v_role_oid, n.oid, 'USAGE')
      and has_function_privilege(v_role_oid, p.oid, 'EXECUTE')
      and p.oid not in (
        'public.create_barber_booking(text,text,text,text,date,time)'::regprocedure,
        'public.available_booking_slots(date,text,text)'::regprocedure
      )
      -- Trigger-returning routines cannot be invoked as RPCs, and this role
      -- has neither table TRIGGER privileges nor schema CREATE privileges.
      and p.prorettype <> 'trigger'::regtype
  ) then
    raise exception 'booking_gateway can execute a non-approved application function';
  end if;

  -- PostgreSQL grants USAGE on trusted languages and types to PUBLIC by
  -- default. Those grants only enable creating dependent objects, which is
  -- impossible here because CREATE is denied on every non-system schema.
  if exists (
    select 1 from pg_catalog.pg_language l
    where has_language_privilege(v_role_oid, l.oid, 'USAGE')
      and exists (
        select 1 from pg_catalog.pg_namespace n
        where n.nspname <> 'information_schema'
          and left(n.nspname, 3) <> 'pg_'
          and has_schema_privilege(v_role_oid, n.oid, 'CREATE')
      )
  ) then
    raise exception 'booking_gateway can use a procedural language in a creatable schema';
  end if;

  if exists (
    select 1 from pg_catalog.pg_type t
    join pg_catalog.pg_namespace n on n.oid = t.typnamespace
    where n.nspname <> 'information_schema'
      and left(n.nspname, 3) <> 'pg_'
      and has_schema_privilege(v_role_oid, n.oid, 'USAGE')
      and has_schema_privilege(v_role_oid, n.oid, 'CREATE')
      and has_type_privilege(v_role_oid, t.oid, 'USAGE')
  ) then
    raise exception 'booking_gateway can use user-defined types in a creatable schema';
  end if;

  if exists (
    select 1 from pg_catalog.pg_foreign_data_wrapper f
    where has_foreign_data_wrapper_privilege(v_role_oid, f.oid, 'USAGE')
  ) or exists (
    select 1 from pg_catalog.pg_foreign_server s
    where has_server_privilege(v_role_oid, s.oid, 'USAGE')
  ) then
    raise exception 'booking_gateway has foreign-data access privileges';
  end if;

  if exists (
    select 1 from pg_catalog.pg_tablespace t
    where has_tablespace_privilege(v_role_oid, t.oid, 'CREATE')
  ) then
    raise exception 'booking_gateway has tablespace privileges';
  end if;

  if exists (
    select 1 from pg_catalog.pg_largeobject_metadata lo
    cross join lateral pg_catalog.aclexplode(
      coalesce(lo.lomacl, pg_catalog.acldefault('L', lo.lomowner))
    ) acl
    where acl.grantee in (0, v_role_oid)
      and acl.privilege_type in ('SELECT', 'UPDATE')
  ) then
    raise exception 'booking_gateway has large-object privileges through a direct or PUBLIC grant';
  end if;

  -- PostgreSQL 15+ supports per-parameter SET/ALTER SYSTEM ACLs. Check them
  -- dynamically so older supported server versions fail only if the catalog
  -- exists and grants are actually present.
  if pg_catalog.to_regclass('pg_catalog.pg_parameter_acl') is not null then
    execute $parameter_check$
      select exists (
        select 1
        from pg_catalog.pg_parameter_acl p
        cross join lateral pg_catalog.aclexplode(p.paracl) acl
        where acl.grantee in (0, $1)
          and acl.privilege_type in ('SET', 'ALTER SYSTEM')
      )
    $parameter_check$ into v_has_parameter_access using v_role_oid;

    if v_has_parameter_access then
      raise exception 'booking_gateway has PostgreSQL parameter privileges';
    end if;
  end if;
end;
$privilege_audit$;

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
$$;
