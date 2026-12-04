-- 036 · Academic desk: remedial groups, class observations, promotion review, student doubts.

create table remedial_groups (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  name          text not null,
  subject       text not null,
  section_id    uuid not null references sections(id) on delete cascade,
  threshold     int not null default 40 check (threshold between 1 and 100),
  meets         text not null default '',
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (school_id, id)
);
create index remedial_groups_section_idx on remedial_groups (section_id);
select apply_tenant_policy('remedial_groups');

create table remedial_members (
  group_id    uuid not null references remedial_groups(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  added_at    timestamptz not null default now(),
  primary key (group_id, student_id)
);
select apply_tenant_policy('remedial_members');

create table observations (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  teacher_id   uuid not null references users(id) on delete cascade,
  observer_id  uuid references users(id) on delete set null,
  section_id   uuid references sections(id) on delete set null,
  subject      text not null default '',
  observed_on  date not null,
  ratings      jsonb not null default '{}',
  overall      numeric(2, 1),
  strengths    text not null default '',
  next_steps   text not null default '',
  status       text not null default 'draft' check (status in ('draft', 'shared')),
  shared_at    timestamptz,
  created_at   timestamptz not null default now(),
  unique (school_id, id)
);
create index observations_teacher_idx on observations (teacher_id, observed_on desc);
select apply_tenant_policy('observations');

create table promotion_decisions (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  student_id        uuid not null references students(id) on delete cascade,
  academic_year_id  uuid not null references academic_years(id) on delete cascade,
  decision          text not null check (decision in ('promote', 'hold')),
  remark            text not null default '',
  decided_by        uuid references users(id) on delete set null,
  decided_at        timestamptz not null default now(),
  unique (student_id, academic_year_id)
);
select apply_tenant_policy('promotion_decisions');

create table doubts (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  asked_by     uuid references users(id) on delete set null,
  subject      text not null,
  question     text not null,
  status       text not null default 'open' check (status in ('open', 'answered')),
  answer       text,
  answered_by  uuid references users(id) on delete set null,
  answered_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (school_id, id)
);
create index doubts_student_idx on doubts (student_id, created_at desc);
create index doubts_open_idx on doubts (school_id, status, created_at);
select apply_tenant_policy('doubts');

-- A row can only point at rows of its own school (see migration 016).
alter table remedial_groups add constraint remedial_groups_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table remedial_groups add constraint remedial_groups_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table remedial_members add constraint remedial_members_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table remedial_members add constraint remedial_members_group_id_same_school
  foreign key (school_id, group_id) references remedial_groups (school_id, id) deferrable initially deferred;
alter table observations add constraint observations_teacher_id_same_school
  foreign key (school_id, teacher_id) references users (school_id, id) deferrable initially deferred;
alter table observations add constraint observations_observer_id_same_school
  foreign key (school_id, observer_id) references users (school_id, id) deferrable initially deferred;
alter table observations add constraint observations_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table promotion_decisions add constraint promotion_decisions_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table promotion_decisions add constraint promotion_decisions_year_same_school
  foreign key (school_id, academic_year_id) references academic_years (school_id, id) deferrable initially deferred;
alter table promotion_decisions add constraint promotion_decisions_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table doubts add constraint doubts_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table doubts add constraint doubts_asked_by_same_school
  foreign key (school_id, asked_by) references users (school_id, id) deferrable initially deferred;
alter table doubts add constraint doubts_answered_by_same_school
  foreign key (school_id, answered_by) references users (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['observation.manage']
  where is_system and key in ('school_admin', 'principal') and not ('observation.manage' = any(permissions));
