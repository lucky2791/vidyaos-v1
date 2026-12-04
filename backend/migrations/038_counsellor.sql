-- 038 · Counsellor: cases under a code, private session notes (encrypted by the app), private requests, appointments.
--
-- Privacy by design: only users whose role has `counsellor.manage` can read any of this. The default School Admin
-- and Principal roles do not have it; a school gives it to a counsellor deliberately. Notes and request texts are
-- stored encrypted (AES-256-GCM, key from the app secret), so a database dump does not show them.

create table counsellor_cases (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  code          text not null,
  status        text not null default 'open' check (status in ('open', 'closed')),
  follow_up_on  date,
  opened_by     uuid references users(id) on delete set null,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  unique (school_id, code),
  unique (school_id, id)
);
create index counsellor_cases_student_idx on counsellor_cases (student_id);
create unique index counsellor_cases_one_open_uq on counsellor_cases (student_id) where status = 'open';
select apply_tenant_policy('counsellor_cases');

create table counsellor_notes (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  case_id     uuid not null references counsellor_cases(id) on delete cascade,
  session_on  date not null,
  body_enc    text not null,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index counsellor_notes_case_idx on counsellor_notes (case_id, session_on desc);
select apply_tenant_policy('counsellor_notes');

create table counsellor_requests (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  requested_by  uuid references users(id) on delete set null,
  note_enc      text,
  status        text not null default 'new' check (status in ('new', 'seen', 'scheduled')),
  created_at    timestamptz not null default now(),
  unique (school_id, id)
);
create index counsellor_requests_status_idx on counsellor_requests (school_id, status, created_at);
select apply_tenant_policy('counsellor_requests');

create table counsellor_appointments (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  counsellor_id uuid references users(id) on delete set null,
  request_id    uuid references counsellor_requests(id) on delete set null,
  on_date       date not null,
  at_time       text not null,
  status        text not null default 'booked' check (status in ('booked', 'done', 'cancelled')),
  created_at    timestamptz not null default now()
);
create index counsellor_appointments_date_idx on counsellor_appointments (school_id, on_date);
select apply_tenant_policy('counsellor_appointments');

-- A row can only point at rows of its own school (see migration 016).
alter table counsellor_cases add constraint counsellor_cases_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table counsellor_cases add constraint counsellor_cases_opened_by_same_school foreign key (school_id, opened_by) references users (school_id, id) deferrable initially deferred;
alter table counsellor_notes add constraint counsellor_notes_case_id_same_school foreign key (school_id, case_id) references counsellor_cases (school_id, id) deferrable initially deferred;
alter table counsellor_notes add constraint counsellor_notes_created_by_same_school foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table counsellor_requests add constraint counsellor_requests_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table counsellor_requests add constraint counsellor_requests_requested_by_same_school foreign key (school_id, requested_by) references users (school_id, id) deferrable initially deferred;
alter table counsellor_appointments add constraint counsellor_appointments_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table counsellor_appointments add constraint counsellor_appointments_counsellor_id_same_school foreign key (school_id, counsellor_id) references users (school_id, id) deferrable initially deferred;
alter table counsellor_appointments add constraint counsellor_appointments_request_id_same_school foreign key (school_id, request_id) references counsellor_requests (school_id, id) deferrable initially deferred;

-- A Counsellor role for every existing school. New schools get it from SYSTEM_ROLES.
insert into roles (school_id, key, name, description, permissions, is_system)
select s.id, 'counsellor', 'Counsellor', 'Private counselling cases, notes and appointments.',
       array['dashboard.read', 'academics.read', 'students.read', 'counsellor.manage'], true
from schools s
where not exists (select 1 from roles r where r.school_id = s.id and r.key = 'counsellor');
