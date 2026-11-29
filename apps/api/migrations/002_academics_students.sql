-- 002 · Academics (years, classes, sections) and students with guardians.

create table academic_years (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null,
  starts_on   date not null,
  ends_on     date not null,
  is_current  boolean not null default false,
  check (ends_on > starts_on),
  unique (school_id, name)
);
create unique index academic_years_current_uq on academic_years (school_id) where is_current;
select apply_tenant_policy('academic_years');

create table classes (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null,
  grade       int not null check (grade between -2 and 12),   -- -2 Nursery, -1 LKG, 0 UKG
  created_at  timestamptz not null default now(),
  unique (school_id, name)
);
select apply_tenant_policy('classes');

create table sections (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  class_id          uuid not null references classes(id) on delete cascade,
  name              text not null,
  room              text,
  class_teacher_id  uuid references users(id) on delete set null,
  capacity          int not null default 40 check (capacity > 0),
  unique (class_id, name)
);
create index sections_teacher_idx on sections (class_teacher_id);
select apply_tenant_policy('sections');

create table students (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  admission_no  text not null,
  first_name    text not null,
  last_name     text not null default '',
  gender        text not null check (gender in ('M', 'F', 'O')),
  dob           date,
  class_id      uuid not null references classes(id) on delete restrict,
  section_id    uuid not null references sections(id) on delete restrict,
  roll_no       int,
  blood_group   text,
  address       text,
  status        text not null default 'active' check (status in ('active', 'inactive', 'alumni')),
  admitted_on   date not null default current_date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (school_id, admission_no)
);
create index students_section_idx on students (section_id, roll_no);
create index students_class_idx on students (school_id, class_id);
create index students_name_trgm on students using gin ((first_name || ' ' || last_name) gin_trgm_ops);
create trigger students_touch before update on students for each row execute function touch_updated_at();
select apply_tenant_policy('students');

-- Links a parent/guardian user account to a student.
create table guardians (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  relation    text not null default 'Parent' check (relation in ('Father', 'Mother', 'Guardian', 'Parent')),
  is_primary  boolean not null default false,
  unique (student_id, user_id)
);
create index guardians_user_idx on guardians (user_id);
select apply_tenant_policy('guardians');
