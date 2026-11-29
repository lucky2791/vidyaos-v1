-- 003 · Daily attendance. One row per student per day; client_op_id makes offline sync idempotent.

create table attendance (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  section_id    uuid not null references sections(id) on delete cascade,
  date          date not null,
  status        text not null check (status in ('P', 'A', 'L', 'H')),   -- present, absent, late, half-day
  remark        text,
  marked_by     uuid references users(id) on delete set null,
  marked_at     timestamptz not null default now(),
  client_op_id  text,
  unique (student_id, date)
);
create index attendance_section_date_idx on attendance (section_id, date);
create index attendance_school_date_idx on attendance (school_id, date);
select apply_tenant_policy('attendance');

-- School holidays: days on which attendance is not expected.
create table holidays (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  date       date not null,
  name       text not null,
  unique (school_id, date)
);
select apply_tenant_policy('holidays');
