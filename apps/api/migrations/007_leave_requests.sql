-- 007 · Phase 3 (part 2): student leave requests from parents, decided by the class teacher.

create table leave_requests (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  student_id     uuid not null references students(id) on delete cascade,
  from_date      date not null,
  to_date        date not null,
  reason         text not null,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by   uuid references users(id) on delete set null,
  decided_by     uuid references users(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  check (to_date >= from_date)
);
create index leave_requests_student_idx on leave_requests (student_id, from_date desc);
create index leave_requests_status_idx on leave_requests (school_id, status, created_at desc);
select apply_tenant_policy('leave_requests');

update roles set permissions = permissions || array['leave.decide']
  where is_system and key in ('school_admin', 'principal', 'teacher') and not ('leave.decide' = any(permissions));
