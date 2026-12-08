-- 040 · Card and fingerprint machines (eSSL / ZKTeco "push" or ADMS protocol).
--
-- The machine keeps the fingerprints and cards. Only the number it knows a person by (its "user ID")
-- and the time of each punch reach this database.

-- A machine says who it is by its serial number and nothing else, so a serial belongs to one school only.
create table biometric_devices (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  serial        text not null unique,
  name          text not null,
  active        boolean not null default true,
  -- When set, punches are accepted from this internet address only.
  locked_ip     text,
  last_seen_at  timestamptz,
  last_seen_ip  text,
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (school_id, id)
);
select apply_tenant_policy('biometric_devices');

-- Whose number is whose. One number per person, one person per number.
create table biometric_ids (
  school_id   uuid not null references schools(id) on delete cascade,
  pin         text not null,
  student_id  uuid references students(id) on delete cascade,
  user_id     uuid references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (school_id, pin),
  check (num_nonnulls(student_id, user_id) = 1)
);
create unique index biometric_ids_student_uq on biometric_ids (student_id) where student_id is not null;
create unique index biometric_ids_user_uq on biometric_ids (user_id) where user_id is not null;
select apply_tenant_policy('biometric_ids');

create table biometric_punches (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  device_id   uuid not null references biometric_devices(id) on delete cascade,
  pin         text not null,
  punched_at  timestamptz not null,
  -- The day and clock time as the school reads them.
  on_date     date not null,
  at_time     text not null,
  result      text not null default 'unknown' check (result in ('unknown', 'marked', 'already', 'holiday', 'inactive', 'old')),
  created_at  timestamptz not null default now(),
  -- A machine sends the same punch again when it did not hear the answer.
  unique (device_id, pin, punched_at)
);
create index biometric_punches_day_idx on biometric_punches (school_id, on_date, punched_at desc);
select apply_tenant_policy('biometric_punches');

-- A row can only point at rows of its own school (see migration 016).
alter table biometric_devices add constraint biometric_devices_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table biometric_ids add constraint biometric_ids_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table biometric_ids add constraint biometric_ids_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table biometric_punches add constraint biometric_punches_device_id_same_school
  foreign key (school_id, device_id) references biometric_devices (school_id, id) deferrable initially deferred;
