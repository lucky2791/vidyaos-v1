-- 042 · Subject master: the school writes each subject once, and says which classes study it.
--
-- The timetable, homework and exam records keep the subject's name as text, so nothing already
-- entered changes. The master supplies the choices, which keeps the spelling the same.

create table subjects (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null check (length(name) between 1 and 40),
  created_at  timestamptz not null default now(),
  unique (school_id, id)
);
create unique index subjects_name_uq on subjects (school_id, lower(name));
select apply_tenant_policy('subjects');

create table class_subjects (
  school_id   uuid not null references schools(id) on delete cascade,
  class_id    uuid not null references classes(id) on delete cascade,
  subject_id  uuid not null references subjects(id) on delete cascade,
  primary key (class_id, subject_id)
);
create index class_subjects_subject_idx on class_subjects (subject_id);
select apply_tenant_policy('class_subjects');

-- A row can only point at rows of its own school (see migration 016).
alter table class_subjects add constraint class_subjects_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table class_subjects add constraint class_subjects_subject_id_same_school
  foreign key (school_id, subject_id) references subjects (school_id, id) deferrable initially deferred;
