-- Per-barber full-day booking blocks. Existing bookings are never changed.

create table public.barber_day_blocks (
  id uuid primary key default gen_random_uuid(),
  barber_id text not null references public.barbers (id) on delete restrict,
  blocked_date date not null,
  reason text check (reason is null or reason in (
    'day_off', 'vacation', 'holiday', 'personal_commitment', 'other'
  )),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint barber_day_blocks_barber_date_key unique (barber_id, blocked_date)
);

alter table public.barber_day_blocks enable row level security;

revoke all privileges on table public.barber_day_blocks from public, anon, authenticated;
grant select on table public.barber_day_blocks to authenticated;

create policy "Admins can read barber day blocks"
on public.barber_day_blocks
for select to authenticated
using ((select public.is_barber_admin()));

create or replace function public.public_barber_blocked_dates(
  p_barber_id text,
  p_from_date date,
  p_to_date date
)
returns table (blocked_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_barber_id is null or pg_catalog.char_length(p_barber_id) not between 1 and 100
    or p_from_date is null or p_to_date is null
    or p_to_date < p_from_date or p_to_date - p_from_date > 62
    or p_to_date < v_today or p_from_date > v_today + 60 then
    return;
  end if;

  return query
  select b.blocked_date
  from public.barber_day_blocks b
  join public.barbers br on br.id = b.barber_id and br.active
  where b.barber_id = p_barber_id
    and b.blocked_date between greatest(p_from_date, v_today)
      and least(p_to_date, v_today + 60)
  order by b.blocked_date;
end;
$$;

revoke all on function public.public_barber_blocked_dates(text, date, date) from public;
grant execute on function public.public_barber_blocked_dates(text, date, date) to anon, authenticated;

-- This RPC is the only creation path. It takes the same advisory locks, in the
-- same order, as guard_booking_schedule. If active bookings exist after the
-- locks are held, it returns admin-only details and inserts nothing.
create or replace function public.admin_create_barber_day_blocks(
  p_barber_id text,
  p_blocked_dates date[],
  p_reason text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (pg_catalog.now() at time zone 'America/Sao_Paulo')::date;
  v_weekday integer;
  v_date date;
  v_conflicts jsonb;
  v_inserted integer;
begin
  if not public.is_barber_admin() then
    raise exception using message = 'ADMIN_REQUIRED', errcode = '42501';
  end if;

  if p_barber_id is null or pg_catalog.char_length(p_barber_id) not between 1 and 100
    or p_blocked_dates is null or pg_catalog.cardinality(p_blocked_dates) not between 1 and 31
    or exists (select 1 from pg_catalog.unnest(p_blocked_dates) as selected(d) where d is null)
    or (select pg_catalog.count(distinct d) from pg_catalog.unnest(p_blocked_dates) as selected(d))
      <> pg_catalog.cardinality(p_blocked_dates)
    or exists (select 1 from pg_catalog.unnest(p_blocked_dates) as selected(d) where d < v_today)
    or (p_reason is not null and p_reason not in (
      'day_off', 'vacation', 'holiday', 'personal_commitment', 'other'
    )) then
    raise exception using message = 'INVALID_BARBER_DAY_BLOCK', errcode = '22023';
  end if;

  if not exists (
    select 1 from public.barbers b where b.id = p_barber_id and b.active
  ) then
    raise exception using message = 'BARBER_UNAVAILABLE', errcode = 'P0001';
  end if;

  -- Match the booking trigger's weekday lock, then date lock. Sorting makes a
  -- multi-date request deterministic and avoids deadlocks with other batches.
  for v_weekday in
    select distinct extract(dow from selected.d)::integer
    from pg_catalog.unnest(p_blocked_dates) as selected(d)
    order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(p_barber_id), v_weekday
    );
  end loop;

  for v_date in
    select selected.d
    from pg_catalog.unnest(p_blocked_dates) as selected(d)
    order by selected.d
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(p_barber_id), pg_catalog.hashtext(v_date::text)
    );
  end loop;

  -- Keep this VOLATILE function at PostgreSQL's normal READ COMMITTED level:
  -- after any lock wait, the following query sees bookings committed meanwhile.
  select pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'date', b.appointment_date,
      'time', pg_catalog.to_char(b.start_time, 'HH24:MI'),
      'clientName', c.full_name,
      'serviceName', s.name,
      'status', b.status
    ) order by b.appointment_date, b.start_time
  )
  into v_conflicts
  from public.bookings b
  join public.clients c on c.id = b.client_id
  join public.services s on s.id = b.service_id
  where b.barber_id = p_barber_id
    and b.appointment_date = any (p_blocked_dates)
    and b.status in ('pending', 'confirmed');

  if v_conflicts is not null then
    return pg_catalog.jsonb_build_object(
      'created', false,
      'conflicts', v_conflicts
    );
  end if;

  insert into public.barber_day_blocks (barber_id, blocked_date, reason, created_by)
  select p_barber_id, selected.d, p_reason, auth.uid()
  from pg_catalog.unnest(p_blocked_dates) as selected(d)
  order by selected.d
  on conflict (barber_id, blocked_date) do nothing;

  get diagnostics v_inserted = row_count;
  return pg_catalog.jsonb_build_object(
    'created', true,
    'insertedCount', v_inserted
  );
end;
$$;

revoke all on function public.admin_create_barber_day_blocks(text, date[], text) from public, anon;
grant execute on function public.admin_create_barber_day_blocks(text, date[], text) to authenticated;

create or replace function public.admin_remove_barber_day_block(p_block_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_barber_id text;
  v_blocked_date date;
begin
  if not public.is_barber_admin() then
    raise exception using message = 'ADMIN_REQUIRED', errcode = '42501';
  end if;
  if p_block_id is null then
    raise exception using message = 'INVALID_BARBER_DAY_BLOCK', errcode = '22023';
  end if;

  select b.barber_id, b.blocked_date into v_barber_id, v_blocked_date
  from public.barber_day_blocks b
  where b.id = p_block_id;
  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_barber_id),
    extract(dow from v_blocked_date)::integer
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_barber_id), pg_catalog.hashtext(v_blocked_date::text)
  );

  delete from public.barber_day_blocks where id = p_block_id;
  return found;
end;
$$;

revoke all on function public.admin_remove_barber_day_block(uuid) from public, anon;
grant execute on function public.admin_remove_barber_day_block(uuid) to authenticated;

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
  v_local_now timestamp := pg_catalog.now() at time zone 'America/Sao_Paulo';
begin
  if p_date is null or p_service_id is null or pg_catalog.char_length(p_service_id) > 100
    or p_barber_id is null or pg_catalog.char_length(p_barber_id) > 100
    or p_date < v_local_now::date or p_date > v_local_now::date + 60 then
    return;
  end if;

  select duration_minutes into v_duration
  from public.services where id = p_service_id and active;
  if not found then return; end if;
  if not exists (select 1 from public.barbers where id = p_barber_id and active) then return; end if;
  if exists (
    select 1 from public.barber_day_blocks b
    where b.barber_id = p_barber_id and b.blocked_date = p_date
  ) then return; end if;

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = extract(dow from p_date)::smallint and is_open;
  if not found then return; end if;

  return query
  select pg_catalog.to_char(g.slot_at, 'HH24:MI')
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
        and pg_catalog.tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && pg_catalog.tsrange(p_date + b.start_time, p_date + b.end_time, '[)')
    )
    and not exists (
      select 1 from public.fixed_appointments f
      where f.active and f.barber_id = p_barber_id
        and f.weekday = extract(dow from p_date)::smallint
        and pg_catalog.tsrange(p_date + g.slot_at::time,
                    p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && pg_catalog.tsrange(p_date + f.start_time,
                       p_date + f.start_time + pg_catalog.make_interval(mins => f.duration_minutes), '[)')
    )
  order by g.slot_at;
end;
$$;

create or replace function public.guard_booking_schedule()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open time;
  v_close time;
begin
  new.end_time := new.start_time + pg_catalog.make_interval(mins => new.duration_minutes);

  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  -- Acquire locks before reading the schedule. Opening-hours updates acquire
  -- every barber/weekday lock; bookings and blocks use weekly then date order.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(new.barber_id),
    extract(dow from new.appointment_date)::integer
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(new.barber_id), pg_catalog.hashtext(new.appointment_date::text)
  );

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = extract(dow from new.appointment_date)::smallint and is_open;

  if not found or new.end_time <= new.start_time or new.start_time < v_open or new.end_time > v_close then
    raise exception using message = 'SLOT_UNAVAILABLE', errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.barber_day_blocks b
    where b.barber_id = new.barber_id and b.blocked_date = new.appointment_date
  ) then
    raise exception using message = 'BARBER_DAY_BLOCKED', errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.fixed_appointments f
    where f.active and f.barber_id = new.barber_id
      and f.weekday = extract(dow from new.appointment_date)::smallint
      and pg_catalog.tsrange(new.appointment_date + new.start_time, new.appointment_date + new.end_time, '[)')
          && pg_catalog.tsrange(new.appointment_date + f.start_time,
                     new.appointment_date + f.start_time + pg_catalog.make_interval(mins => f.duration_minutes), '[)')
  ) then
    raise exception using message = 'SLOT_RESERVED_FOR_FIXED_CLIENT', errcode = '23P01';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.id <> new.id and b.barber_id = new.barber_id
      and b.appointment_date = new.appointment_date
      and b.status in ('pending', 'confirmed')
      and pg_catalog.tsrange(new.appointment_date + new.start_time, new.appointment_date + new.end_time, '[)')
          && pg_catalog.tsrange(b.appointment_date + b.start_time, b.appointment_date + b.end_time, '[)')
  ) then
    raise exception using message = 'SLOT_TAKEN', errcode = '23P01';
  end if;

  return new;
end;
$$;
