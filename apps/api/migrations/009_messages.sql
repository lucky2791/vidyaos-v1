-- 009 · Phase 4: parent ↔ class teacher chat. One thread per student.

create table messages (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  sender_id   uuid references users(id) on delete set null,
  from_parent boolean not null,
  body        text not null,
  created_at  timestamptz not null default clock_timestamp()
);
create index messages_thread_idx on messages (student_id, created_at desc);
select apply_tenant_policy('messages');

create table message_reads (
  student_id    uuid not null references students(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  school_id     uuid not null references schools(id) on delete cascade,
  last_read_at  timestamptz not null default clock_timestamp(),
  primary key (student_id, user_id)
);
select apply_tenant_policy('message_reads');

update roles set permissions = permissions || array['messages.use']
  where is_system and key in ('school_admin', 'principal', 'teacher') and not ('messages.use' = any(permissions));
