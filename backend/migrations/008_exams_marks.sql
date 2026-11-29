-- 008 · Phase 3 (part 3): exams, subject papers, marks and the school's grading table.

-- One row per school. No row means the default (CBSE) table.
create table grading_schemes (
  school_id     uuid primary key references schools(id) on delete cascade,
  mode          text not null check (mode in ('cbse', 'custom', 'marks')),
  bands         jsonb not null default '[]',
  pass_percent  int not null default 33 check (pass_percent between 0 and 100),
  updated_at    timestamptz not null default now()
);
select apply_tenant_policy('grading_schemes');

create table exams (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  academic_year_id  uuid not null references academic_years(id) on delete cascade,
  name              text not null,
  status            text not null default 'draft' check (status in ('draft', 'published')),
  published_at      timestamptz,
  grading           jsonb,          -- copy of the grading table at publish time, so old results never change
  created_at        timestamptz not null default now(),
  unique (academic_year_id, name)
);
select apply_tenant_policy('exams');

create table exam_papers (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  exam_id    uuid not null references exams(id) on delete cascade,
  class_id   uuid not null references classes(id) on delete cascade,
  subject    text not null,
  max_marks  int not null check (max_marks between 1 and 1000),
  unique (exam_id, class_id, subject)
);
select apply_tenant_policy('exam_papers');

create table exam_marks (
  paper_id    uuid not null references exam_papers(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  marks       numeric(5,1) check (marks >= 0),
  absent      boolean not null default false,
  entered_by  uuid references users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (paper_id, student_id),
  check (absent = (marks is null))
);
create index exam_marks_student_idx on exam_marks (student_id);
select apply_tenant_policy('exam_marks');

update roles set permissions = permissions || array['exams.manage']
  where is_system and key in ('school_admin', 'principal') and not ('exams.manage' = any(permissions));
update roles set permissions = permissions || array['marks.enter']
  where is_system and key in ('school_admin', 'principal', 'teacher') and not ('marks.enter' = any(permissions));
