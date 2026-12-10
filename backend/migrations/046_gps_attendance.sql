-- 046 · Staff attendance from their own phone, inside the school's circle.

create table gps_rules (
  school_id   uuid primary key references schools(id) on delete cascade,
  enabled     boolean not null default false,
  lat         double precision check (lat between -90 and 90),
  lng         double precision check (lng between -180 and 180),
  radius_m    int not null default 150 check (radius_m between 50 and 1000),
  -- HH:MM; empty means the time used for the attendance machine.
  late_after  text not null default '' check (late_after = '' or late_after ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  check_out   boolean not null default true,
  one_device  boolean not null default true
);
select apply_tenant_policy('gps_rules');

-- The phone each person checks in with; one phone cannot serve two people.
create table staff_devices (
  school_id      uuid not null references schools(id) on delete cascade,
  user_id        uuid primary key references users(id) on delete cascade,
  device_id      text not null check (length(device_id) between 8 and 80),
  device_name    text not null default '',
  registered_at  timestamptz not null default now(),
  unique (school_id, device_id)
);
select apply_tenant_policy('staff_devices');

-- When and how far from school; the day's P or L itself is in staff_attendance.
create table staff_punches (
  school_id       uuid not null references schools(id) on delete cascade,
  user_id         uuid not null references users(id) on delete cascade,
  date            date not null,
  in_at           timestamptz not null default now(),
  in_distance_m   int not null,
  out_at          timestamptz,
  out_distance_m  int,
  primary key (user_id, date)
);
create index staff_punches_date_idx on staff_punches (school_id, date);
select apply_tenant_policy('staff_punches');

-- A row can only point at rows of its own school (see migration 016).
alter table staff_devices add constraint staff_devices_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table staff_punches add constraint staff_punches_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
