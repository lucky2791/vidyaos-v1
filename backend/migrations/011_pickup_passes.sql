-- 011 · Phase 3: pickup passes. A parent names who will collect the child; staff check the code.

create table pickup_passes (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  person_name  text not null,
  relation     text not null,
  phone        text,
  code         text not null check (code ~ '^[0-9]{6}$'),
  valid_on     date not null,
  created_by   uuid references users(id) on delete set null,
  used_at      timestamptz,
  used_by      uuid references users(id) on delete set null,
  cancelled_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (school_id, valid_on, code)
);
create index pickup_passes_student_idx on pickup_passes (student_id, valid_on desc);
select apply_tenant_policy('pickup_passes');

update roles set permissions = permissions || array['pickup.verify']
  where is_system and key in ('school_admin', 'principal', 'teacher') and not ('pickup.verify' = any(permissions));
