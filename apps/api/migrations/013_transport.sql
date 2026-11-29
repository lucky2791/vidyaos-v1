-- 013 · Phase 3: school buses. Routes, stops, riders, trips and boarding.
-- Only the latest position of a running trip is kept (no location history); it is removed when the trip ends.

create table bus_routes (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null,
  vehicle_no  text not null,
  driver_id   uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (school_id, name)
);
select apply_tenant_policy('bus_routes');

create table bus_stops (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  route_id   uuid not null references bus_routes(id) on delete cascade,
  name       text not null,
  seq        int not null
);
create index bus_stops_route_idx on bus_stops (route_id, seq);
select apply_tenant_policy('bus_stops');

-- A student rides at most one route.
create table bus_riders (
  student_id  uuid primary key references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  route_id    uuid not null references bus_routes(id) on delete cascade,
  stop_id     uuid references bus_stops(id) on delete set null
);
create index bus_riders_route_idx on bus_riders (route_id);
select apply_tenant_policy('bus_riders');

create table bus_trips (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  route_id    uuid not null references bus_routes(id) on delete cascade,
  driver_id   uuid references users(id) on delete set null,
  direction   text not null check (direction in ('pickup', 'drop')),
  trip_date   date not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  lat         double precision check (lat between -90 and 90),
  lng         double precision check (lng between -180 and 180),
  accuracy_m  real,
  located_at  timestamptz
);
-- One running trip per route and per driver.
create unique index bus_trips_route_running on bus_trips (route_id) where ended_at is null;
create unique index bus_trips_driver_running on bus_trips (driver_id) where ended_at is null;
create index bus_trips_date_idx on bus_trips (school_id, trip_date desc);
select apply_tenant_policy('bus_trips');

create table bus_boardings (
  trip_id     uuid not null references bus_trips(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  status      text not null check (status in ('boarded', 'dropped', 'absent')),
  marked_at   timestamptz not null default now(),
  primary key (trip_id, student_id)
);
select apply_tenant_policy('bus_boardings');

update roles set permissions = permissions || array['transport.manage']
  where is_system and key in ('school_admin', 'principal') and not ('transport.manage' = any(permissions));
update roles set permissions = permissions || array['transport.drive']
  where is_system and key = 'school_admin' and not ('transport.drive' = any(permissions));

insert into roles (school_id, key, name, description, permissions, is_system)
  select id, 'driver', 'Driver', 'Runs bus trips and marks who got on and off.', array['transport.drive', 'circulars.read'], true from schools
  on conflict (school_id, key) do nothing;
