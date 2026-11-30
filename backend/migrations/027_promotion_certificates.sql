-- 027 · Year-end promotion with class history, certificates, and details schools are asked for.

alter table students add column category text check (category in ('General', 'OBC', 'SC', 'ST', 'EWS'));
alter table students add column apaar_id text;
alter table students add column pen text;
alter table students add column previous_school text;

-- The class a student was in when a year was closed. Aadhaar numbers are deliberately not stored.
create table student_history (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  student_id        uuid not null references students(id) on delete cascade,
  academic_year_id  uuid not null references academic_years(id) on delete cascade,
  class_id          uuid not null references classes(id) on delete cascade,
  section_id        uuid not null references sections(id) on delete cascade,
  roll_no           int,
  result            text not null check (result in ('promoted', 'detained', 'passed_out')),
  batch_id          uuid not null,
  created_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (student_id, academic_year_id)
);
create index student_history_batch_idx on student_history (batch_id);
select apply_tenant_policy('student_history');
alter table student_history add constraint student_history_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table student_history add constraint student_history_academic_year_id_same_school
  foreign key (school_id, academic_year_id) references academic_years (school_id, id) deferrable initially deferred;
alter table student_history add constraint student_history_class_id_same_school
  foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table student_history add constraint student_history_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table student_history add constraint student_history_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;

-- What was printed is kept, so a later change does not alter an issued certificate.
create table certificates (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  kind        text not null check (kind in ('transfer', 'bonafide', 'character')),
  number      text not null,
  issued_on   date not null,
  data        jsonb not null,
  issued_by   uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (school_id, number)
);
create unique index certificates_one_transfer on certificates (student_id) where kind = 'transfer';
select apply_tenant_policy('certificates');
alter table certificates add constraint certificates_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table certificates add constraint certificates_issued_by_same_school
  foreign key (school_id, issued_by) references users (school_id, id) deferrable initially deferred;
