-- 028 · Controls for the owner (approvals, cash closing) and tools for teachers.

-- A concession or a reversal waiting for an administrator.
create table approval_requests (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  kind          text not null check (kind in ('discount', 'reversal')),
  target_id     uuid not null,
  payload       jsonb not null,
  summary       text not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by  uuid references users(id) on delete set null,
  decided_by    uuid references users(id) on delete set null,
  note          text,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create unique index approval_requests_one_pending on approval_requests (kind, target_id) where status = 'pending';
select apply_tenant_policy('approval_requests');
alter table approval_requests add constraint approval_requests_requested_by_same_school
  foreign key (school_id, requested_by) references users (school_id, id) deferrable initially deferred;
alter table approval_requests add constraint approval_requests_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;

-- Cash counted at the end of the day, against what the books say.
create table cash_closings (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  closing_date    date not null,
  user_id         uuid not null references users(id) on delete cascade,
  expected_paise  bigint not null,
  counted_paise   bigint not null check (counted_paise >= 0),
  note            text,
  created_at      timestamptz not null default now(),
  unique (user_id, closing_date)
);
select apply_tenant_policy('cash_closings');
alter table cash_closings add constraint cash_closings_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;

-- A class teacher's notice goes to the parents of one section.
alter table circulars add column section_ids uuid[] not null default '{}';
alter table circulars drop constraint circulars_audience_check;
alter table circulars add constraint circulars_audience_check check (audience in ('all', 'parents', 'staff', 'classes', 'sections'));

create table exam_remarks (
  exam_id     uuid not null references exams(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  remark      text not null,
  entered_by  uuid references users(id) on delete set null,
  primary key (exam_id, student_id)
);
select apply_tenant_policy('exam_remarks');
alter table exam_remarks add constraint exam_remarks_exam_id_same_school
  foreign key (school_id, exam_id) references exams (school_id, id) deferrable initially deferred;
alter table exam_remarks add constraint exam_remarks_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table exam_remarks add constraint exam_remarks_entered_by_same_school
  foreign key (school_id, entered_by) references users (school_id, id) deferrable initially deferred;

-- Staff-only notes about a student. Parents never see them.
create table student_notes (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  body        text not null,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index student_notes_student_idx on student_notes (student_id, created_at desc);
select apply_tenant_policy('student_notes');
alter table student_notes add constraint student_notes_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table student_notes add constraint student_notes_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;

-- Who takes a period for an absent teacher on one day.
create table substitutions (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  on_date     date not null,
  period_id   uuid not null references timetable_periods(id) on delete cascade,
  section_id  uuid not null references sections(id) on delete cascade,
  teacher_id  uuid not null references users(id) on delete cascade,
  created_by  uuid references users(id) on delete set null,
  unique (on_date, period_id, section_id),
  unique (on_date, period_id, teacher_id)
);
select apply_tenant_policy('substitutions');
alter table substitutions add constraint substitutions_period_id_same_school
  foreign key (school_id, period_id) references timetable_periods (school_id, id) deferrable initially deferred;
alter table substitutions add constraint substitutions_section_id_same_school
  foreign key (school_id, section_id) references sections (school_id, id) deferrable initially deferred;
alter table substitutions add constraint substitutions_teacher_id_same_school
  foreign key (school_id, teacher_id) references users (school_id, id) deferrable initially deferred;
alter table substitutions add constraint substitutions_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
