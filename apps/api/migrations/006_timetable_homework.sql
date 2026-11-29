-- 006 · Phase 3 (part 1): school periods, weekly timetable and homework.

create table timetable_periods (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  number      int not null check (number between 1 and 20),
  label       text not null,
  starts_at   time not null,
  ends_at     time not null,
  is_break    boolean not null default false,
  check (ends_at > starts_at),
  unique (school_id, number)
);
select apply_tenant_policy('timetable_periods');

create table timetable_entries (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  section_id  uuid not null references sections(id) on delete cascade,
  period_id   uuid not null references timetable_periods(id) on delete cascade,
  day         int not null check (day between 1 and 6),          -- 1 Monday … 6 Saturday
  subject     text not null,
  teacher_id  uuid references users(id) on delete set null,
  unique (section_id, day, period_id)
);
-- A teacher cannot be in two sections in the same period.
create unique index timetable_teacher_clash_uq on timetable_entries (teacher_id, day, period_id) where teacher_id is not null;
select apply_tenant_policy('timetable_entries');

create table homework (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  section_id  uuid not null references sections(id) on delete cascade,
  subject     text not null,
  title       text not null,
  details     text not null default '',
  due_date    date not null,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index homework_section_idx on homework (section_id, created_at desc);
create index homework_school_idx on homework (school_id, created_at desc);
select apply_tenant_policy('homework');

-- Existing schools: give the new permissions to the matching system roles.
update roles set permissions = permissions || array['timetable.manage']
  where is_system and key in ('school_admin', 'principal') and not ('timetable.manage' = any(permissions));
update roles set permissions = permissions || array['homework.write']
  where is_system and key in ('school_admin', 'principal', 'teacher') and not ('homework.write' = any(permissions));
