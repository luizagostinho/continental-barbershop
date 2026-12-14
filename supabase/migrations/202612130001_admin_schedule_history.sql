-- Weekly opening hours, recurring fixed-client appointments, and an immutable
-- audit trail for booking creation, status changes, and rescheduling.

create table public.fixed_appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  service_id text not null references public.services (id) on delete restrict,
  barber_id text not null references public.barbers (id) on delete restrict,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  duration_minutes integer not null check (duration_minutes between 1 and 240),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index fixed_appointments_weekly_idx
  on public.fixed_appointments (barber_id, weekday, start_time)
  where active;

create table public.booking_history (
  id bigint generated always as identity primary key,
  booking_id uuid not null,
  client_name text not null,
  client_phone text not null,
  service_name text not null,
  barber_name text not null,
  event_type text not null check (event_type in ('snapshot', 'created', 'status_changed', 'rescheduled')),
  previous_status text,
  new_status text,
  previous_date date,
  new_date date,
  previous_start_time time,
  new_start_time time,
  changed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index booking_history_created_idx on public.booking_history (created_at desc);
create index booking_history_booking_idx on public.booking_history (booking_id, created_at desc);

insert into public.booking_history (
  booking_id, client_name, client_phone, service_name, barber_name,
  event_type, new_status, new_date, new_start_time, created_at
)
select b.id, c.full_name, c.phone, s.name, br.name,
  'snapshot', b.status, b.appointment_date, b.start_time, now()
from public.bookings b
join public.clients c on c.id = b.client_id
join public.services s on s.id = b.service_id
join public.barbers br on br.id = b.barber_id;

create trigger fixed_appointments_touch_updated_at
before update on public.fixed_appointments
for each row execute function public.touch_updated_at();

create or replace function public.guard_fixed_appointment_schedule()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open time;
  v_close time;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not new.active then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.barber_id), new.weekday::integer);
  if new.start_time + make_interval(mins => new.duration_minutes) <= new.start_time then
    raise exception using message = 'FIXED_OUTSIDE_BUSINESS_HOURS', errcode = 'P0001';
  end if;

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = new.weekday and is_open;

  if not found
    or new.start_time < v_open
    or new.start_time + make_interval(mins => new.duration_minutes) > v_close then
    raise exception using message = 'FIXED_OUTSIDE_BUSINESS_HOURS', errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.fixed_appointments f
    where f.id <> new.id and f.active
      and f.barber_id = new.barber_id and f.weekday = new.weekday
      and tsrange(date '2000-01-02' + f.start_time,
                  date '2000-01-02' + f.start_time + make_interval(mins => f.duration_minutes), '[)')
          && tsrange(date '2000-01-02' + new.start_time,
                     date '2000-01-02' + new.start_time + make_interval(mins => new.duration_minutes), '[)')
  ) then
    raise exception using message = 'FIXED_SLOT_TAKEN', errcode = '23P01';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.barber_id = new.barber_id
      and extract(dow from b.appointment_date)::smallint = new.weekday
      and b.appointment_date >= v_today
      and b.status in ('pending', 'confirmed')
      and tsrange(b.appointment_date + b.start_time, b.appointment_date + b.end_time, '[)')
          && tsrange(b.appointment_date + new.start_time,
                     b.appointment_date + new.start_time + make_interval(mins => new.duration_minutes), '[)')
  ) then
    raise exception using message = 'FIXED_CONFLICTS_WITH_BOOKING', errcode = '23P01';
  end if;

  return new;
end;
$$;

create trigger fixed_appointments_guard_schedule
before insert or update of client_id, service_id, barber_id, weekday, start_time, duration_minutes, active
on public.fixed_appointments
for each row execute function public.guard_fixed_appointment_schedule();

-- Serialize every opening-hours change against booking, fixed-appointment,
-- and day-block operations. Acquire all weekly locks in the same key order
-- used by those operations: barber first, then weekday.
create or replace function public.lock_business_hours_schedule_statement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lock record;
begin
  for v_lock in
    select b.id as barber_id, d.weekday
    from public.barbers b
    cross join pg_catalog.generate_series(0, 6) as d(weekday)
    order by b.id, d.weekday
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext(v_lock.barber_id), v_lock.weekday
    );
  end loop;

  return null;
end;
$$;

create trigger business_hours_lock_schedule
before update on public.business_hours
for each statement execute function public.lock_business_hours_schedule_statement();

create or replace function public.guard_business_hours_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if exists (
    select 1 from public.fixed_appointments f
    where f.active and f.weekday = new.weekday
      and (not new.is_open or f.start_time < new.opens_at
        or f.start_time + make_interval(mins => f.duration_minutes) > new.closes_at)
  ) then
    raise exception using message = 'HOURS_CONFLICTS_WITH_FIXED_APPOINTMENT', errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.bookings b
    where extract(dow from b.appointment_date)::smallint = new.weekday
      and b.appointment_date >= v_today
      and b.status in ('pending', 'confirmed')
      and (not new.is_open or b.start_time < new.opens_at or b.end_time > new.closes_at)
  ) then
    raise exception using message = 'HOURS_CONFLICTS_WITH_BOOKING', errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger business_hours_guard_change
before update of opens_at, closes_at, is_open on public.business_hours
for each row execute function public.guard_business_hours_change();

create or replace function public.guard_booking_schedule()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_open time;
  v_close time;
begin
  new.end_time := new.start_time + make_interval(mins => new.duration_minutes);

  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  -- Keep this order consistent with fixed-appointment and day-block changes.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(new.barber_id), extract(dow from new.appointment_date)::integer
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
    select 1 from public.fixed_appointments f
    where f.active and f.barber_id = new.barber_id
      and f.weekday = extract(dow from new.appointment_date)::smallint
      and tsrange(new.appointment_date + new.start_time, new.appointment_date + new.end_time, '[)')
          && tsrange(new.appointment_date + f.start_time,
                     new.appointment_date + f.start_time + make_interval(mins => f.duration_minutes), '[)')
  ) then
    raise exception using message = 'SLOT_RESERVED_FOR_FIXED_CLIENT', errcode = '23P01';
  end if;

  if exists (
    select 1 from public.bookings b
    where b.id <> new.id and b.barber_id = new.barber_id
      and b.appointment_date = new.appointment_date
      and b.status in ('pending', 'confirmed')
      and tsrange(new.appointment_date + new.start_time, new.appointment_date + new.end_time, '[)')
          && tsrange(b.appointment_date + b.start_time, b.appointment_date + b.end_time, '[)')
  ) then
    raise exception using message = 'SLOT_TAKEN', errcode = '23P01';
  end if;

  return new;
end;
$$;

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

create or replace function public.admin_create_fixed_appointment(
  p_client_name text,
  p_client_phone text,
  p_service_id text,
  p_barber_id text,
  p_weekday smallint,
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
  v_fixed_id uuid;
begin
  if not public.is_barber_admin() then
    raise exception using message = 'ADMIN_REQUIRED', errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 100 or char_length(v_phone) not between 10 and 13 or p_weekday not between 0 and 6 then
    raise exception using message = 'INVALID_FIXED_APPOINTMENT', errcode = '22023';
  end if;

  select duration_minutes into v_duration from public.services where id = p_service_id and active;
  if not found or not exists (select 1 from public.barbers where id = p_barber_id and active) then
    raise exception using message = 'SERVICE_OR_BARBER_UNAVAILABLE', errcode = 'P0001';
  end if;

  insert into public.clients (full_name, phone) values (v_name, v_phone)
  on conflict (phone) do nothing;
  select id into v_client_id from public.clients where phone = v_phone;

  insert into public.fixed_appointments (client_id, service_id, barber_id, weekday, start_time, duration_minutes)
  values (v_client_id, p_service_id, p_barber_id, p_weekday, p_start_time, v_duration)
  returning id into v_fixed_id;
  return v_fixed_id;
end;
$$;

create or replace function public.admin_update_business_hours(p_hours jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_updated integer;
begin
  if not public.is_barber_admin() then
    raise exception using message = 'ADMIN_REQUIRED', errcode = '42501';
  end if;
  if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then
    raise exception using message = 'INVALID_BUSINESS_HOURS', errcode = '22023';
  end if;

  for v_row in
    select * from jsonb_to_recordset(p_hours) as x(
      weekday smallint, is_open boolean, opens_at time, closes_at time
    )
  loop
    if v_row.weekday not between 0 and 6 or v_row.closes_at <= v_row.opens_at then
      raise exception using message = 'INVALID_BUSINESS_HOURS', errcode = '22023';
    end if;
    update public.business_hours
    set is_open = v_row.is_open, opens_at = v_row.opens_at, closes_at = v_row.closes_at
    where weekday = v_row.weekday;
    get diagnostics v_updated = row_count;
    if v_updated <> 1 then
      raise exception using message = 'INVALID_BUSINESS_HOURS', errcode = '22023';
    end if;
  end loop;
end;
$$;

create or replace function public.record_booking_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client_name text;
  v_client_phone text;
  v_service_name text;
  v_barber_name text;
begin
  select c.full_name, c.phone, s.name, b.name
  into v_client_name, v_client_phone, v_service_name, v_barber_name
  from public.clients c, public.services s, public.barbers b
  where c.id = new.client_id and s.id = new.service_id and b.id = new.barber_id;

  if tg_op = 'INSERT' then
    insert into public.booking_history (
      booking_id, client_name, client_phone, service_name, barber_name,
      event_type, new_status, new_date, new_start_time, changed_by
    ) values (
      new.id, v_client_name, v_client_phone, v_service_name, v_barber_name,
      'created', new.status, new.appointment_date, new.start_time, auth.uid()
    );
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.booking_history (
      booking_id, client_name, client_phone, service_name, barber_name,
      event_type, previous_status, new_status, new_date, new_start_time, changed_by
    ) values (
      new.id, v_client_name, v_client_phone, v_service_name, v_barber_name,
      'status_changed', old.status, new.status, new.appointment_date, new.start_time, auth.uid()
    );
  end if;

  if old.appointment_date is distinct from new.appointment_date or old.start_time is distinct from new.start_time then
    insert into public.booking_history (
      booking_id, client_name, client_phone, service_name, barber_name,
      event_type, previous_date, new_date, previous_start_time, new_start_time, new_status, changed_by
    ) values (
      new.id, v_client_name, v_client_phone, v_service_name, v_barber_name,
      'rescheduled', old.appointment_date, new.appointment_date, old.start_time, new.start_time, new.status, auth.uid()
    );
  end if;
  return new;
end;
$$;

create trigger bookings_record_history
after insert or update of status, appointment_date, start_time
on public.bookings
for each row execute function public.record_booking_history();

alter table public.fixed_appointments enable row level security;
alter table public.booking_history enable row level security;

grant update on public.business_hours to authenticated;
grant select, update on public.fixed_appointments to authenticated;
grant select on public.booking_history to authenticated;

create policy "Admins can update opening hours" on public.business_hours
for update to authenticated using ((select public.is_barber_admin()))
with check ((select public.is_barber_admin()));
create policy "Admins can read fixed appointments" on public.fixed_appointments
for select to authenticated using ((select public.is_barber_admin()));
create policy "Admins can update fixed appointments" on public.fixed_appointments
for update to authenticated using ((select public.is_barber_admin()))
with check ((select public.is_barber_admin()));
create policy "Admins can read booking history" on public.booking_history
for select to authenticated using ((select public.is_barber_admin()));

revoke all on public.fixed_appointments, public.booking_history from anon, authenticated;
grant select, update on public.fixed_appointments to authenticated;
grant select on public.booking_history to authenticated;
revoke all on sequence public.booking_history_id_seq from public, anon, authenticated;

revoke all on function public.admin_create_fixed_appointment(text, text, text, text, smallint, time) from public, anon;
grant execute on function public.admin_create_fixed_appointment(text, text, text, text, smallint, time) to authenticated;
revoke all on function public.admin_update_business_hours(jsonb) from public, anon;
grant execute on function public.admin_update_business_hours(jsonb) to authenticated;
revoke all on function public.available_booking_slots(date, text, text) from public;
grant execute on function public.available_booking_slots(date, text, text) to anon, authenticated;

comment on table public.fixed_appointments is 'Weekly recurring appointments that reserve the slot for a regular client.';
comment on table public.booking_history is 'Append-only snapshots of booking creation, status changes, and rescheduling.';
