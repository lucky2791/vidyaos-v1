-- 010 · Phase 4: staff attendance and staff leave.

create table staff_attendance (
  school_id  uuid not null references schools(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  date       date not null,
  status     text not null check (status in ('P', 'A', 'L', 'H')),
  marked_by  uuid references users(id) on delete set null,
  marked_at  timestamptz not null default now(),
  primary key (user_id, date)
);
create index staff_attendance_date_idx on staff_attendance (school_id, date);
select apply_tenant_policy('staff_attendance');

create table staff_leaves (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  user_id        uuid not null references users(id) on delete cascade,
  kind           text not null check (kind in ('casual', 'sick', 'other')),
  from_date      date not null,
  to_date        date not null,
  reason         text not null,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by     uuid references users(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  check (to_date >= from_date)
);
create index staff_leaves_user_idx on staff_leaves (user_id, from_date desc);
create index staff_leaves_status_idx on staff_leaves (school_id, status, created_at desc);
select apply_tenant_policy('staff_leaves');

update roles set permissions = permissions || array['hr.manage']
  where is_system and key in ('school_admin', 'principal') and not ('hr.manage' = any(permissions));
