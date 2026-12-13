create table public.barber_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.services (
  id text primary key,
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  duration_minutes integer not null check (duration_minutes between 1 and 240),
  active boolean not null default true
);

create table public.barbers (
  id text primary key,
  name text not null,
  active boolean not null default true
);

create table public.business_hours (
  weekday smallint primary key check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  is_open boolean not null default true,
  check (closes_at > opens_at)
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 100),
  phone text not null unique check (phone ~ '^[0-9]{10,13}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  service_id text not null references public.services (id) on delete restrict,
  barber_id text not null references public.barbers (id) on delete restrict,
  appointment_date date not null,
  start_time time not null,
  end_time time not null,
  duration_minutes integer not null check (duration_minutes between 1 and 240),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);

create index bookings_schedule_idx on public.bookings (barber_id, appointment_date, start_time);
create index bookings_client_idx on public.bookings (client_id, created_at desc);

insert into public.services (id, name, price_cents, duration_minutes) values
  ('barba', 'Barba', 2500, 20),
  ('corte', 'Corte', 4000, 30),
  ('corte-barba', 'Corte e barba', 5500, 40),
  ('corte-sobrancelha', 'Corte e sobrancelha', 4500, 30),
  ('pezinho', 'Pezinho', 2000, 10),
  ('sobrancelha', 'Sobrancelha', 1500, 5);

insert into public.barbers (id, name) values ('eduardo-souza', 'Eduardo Souza');

insert into public.business_hours (weekday, opens_at, closes_at, is_open) values
  (0, '09:00', '20:00', false),
  (1, '09:00', '20:00', true),
  (2, '09:00', '20:00', true),
  (3, '09:00', '20:00', true),
  (4, '09:00', '20:00', true),
  (5, '09:00', '20:00', true),
  (6, '09:00', '20:00', true);

create or replace function public.is_barber_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.barber_admins
    where user_id = (select auth.uid())
  );
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger clients_touch_updated_at
before update on public.clients
for each row execute function public.touch_updated_at();

create trigger bookings_touch_updated_at
before update on public.bookings
for each row execute function public.touch_updated_at();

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

  select opens_at, closes_at into v_open, v_close
  from public.business_hours
  where weekday = extract(dow from new.appointment_date)::smallint and is_open;

  if not found or new.start_time < v_open or new.end_time > v_close then
    raise exception using message = 'SLOT_UNAVAILABLE', errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(new.barber_id), hashtext(new.appointment_date::text));

  if exists (
    select 1
    from public.bookings b
    where b.id <> new.id
      and b.barber_id = new.barber_id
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

create trigger bookings_guard_schedule
before insert or update of barber_id, appointment_date, start_time, duration_minutes, status
on public.bookings
for each row execute function public.guard_booking_schedule();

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
  if p_date < v_local_now::date or p_date > v_local_now::date + 60 then
    return;
  end if;

  select duration_minutes into v_duration
  from public.services where id = p_service_id and active;
  if not found then return; end if;

  if not exists (select 1 from public.barbers where id = p_barber_id and active) then
    return;
  end if;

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
      select 1
      from public.bookings b
      where b.barber_id = p_barber_id
        and b.appointment_date = p_date
        and b.status in ('pending', 'confirmed')
        and tsrange(p_date + g.slot_at::time, p_date + g.slot_at::time + pg_catalog.make_interval(mins => v_duration), '[)')
            && tsrange(p_date + b.start_time, p_date + b.end_time, '[)')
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

create or replace function public.admin_reschedule_booking(
  p_booking_id uuid,
  p_date date,
  p_start_time time
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_local_time time := (now() at time zone 'America/Sao_Paulo')::time;
begin
  if not public.is_barber_admin() then
    raise exception using message = 'ADMIN_REQUIRED', errcode = '42501';
  end if;

  if p_date < v_today or p_date > v_today + 60 or (p_date = v_today and p_start_time <= v_local_time) then
    raise exception using message = 'SLOT_UNAVAILABLE', errcode = 'P0001';
  end if;

  update public.bookings
  set appointment_date = p_date, start_time = p_start_time
  where id = p_booking_id and status in ('pending', 'confirmed');

  if not found then
    raise exception using message = 'BOOKING_NOT_FOUND_OR_CLOSED', errcode = 'P0002';
  end if;
end;
$$;

alter table public.barber_admins enable row level security;
alter table public.services enable row level security;
alter table public.barbers enable row level security;
alter table public.business_hours enable row level security;
alter table public.clients enable row level security;
alter table public.bookings enable row level security;

revoke all on public.barber_admins, public.services, public.barbers, public.business_hours, public.clients, public.bookings from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.services, public.barbers, public.business_hours to anon, authenticated;
grant select on public.barber_admins, public.clients, public.bookings to authenticated;
grant update on public.clients, public.bookings to authenticated;

create policy "Public can read active services" on public.services
for select to anon, authenticated using (active or (select public.is_barber_admin()));
create policy "Public can read active barbers" on public.barbers
for select to anon, authenticated using (active or (select public.is_barber_admin()));
create policy "Public can read opening hours" on public.business_hours
for select to anon, authenticated using (true);
create policy "Admin can read own admin record" on public.barber_admins
for select to authenticated using (user_id = (select auth.uid()));
create policy "Admins can read clients" on public.clients
for select to authenticated using ((select public.is_barber_admin()));
create policy "Admins can update clients" on public.clients
for update to authenticated using ((select public.is_barber_admin())) with check ((select public.is_barber_admin()));
create policy "Admins can read bookings" on public.bookings
for select to authenticated using ((select public.is_barber_admin()));
create policy "Admins can update bookings" on public.bookings
for update to authenticated using ((select public.is_barber_admin())) with check ((select public.is_barber_admin()));

revoke all on function public.is_barber_admin() from public;
grant execute on function public.is_barber_admin() to anon, authenticated;
revoke all on function public.available_booking_slots(date, text, text) from public;
grant execute on function public.available_booking_slots(date, text, text) to anon, authenticated;
revoke all on function public.create_barber_booking(text, text, text, text, date, time) from public;
grant execute on function public.create_barber_booking(text, text, text, text, date, time) to anon, authenticated;
revoke all on function public.admin_reschedule_booking(uuid, date, time) from public, anon;
grant execute on function public.admin_reschedule_booking(uuid, date, time) to authenticated;

comment on table public.clients is 'Private client records; only barber admins can read or update them.';
comment on table public.bookings is 'Bookings are created through the protected RPC so overlapping times are serialized and rejected.';
