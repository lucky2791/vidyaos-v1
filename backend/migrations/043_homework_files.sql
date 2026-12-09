-- 043 · Homework can be edited, and can carry up to three pictures or PDFs (kept like the school's other pictures).

alter table homework add column edited_at timestamptz;
alter table homework add constraint homework_school_id_key unique (school_id, id);

create table homework_files (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  homework_id  uuid not null references homework(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 100),
  mime         text not null check (mime in ('image/png', 'image/jpeg', 'application/pdf')),
  size_bytes   integer not null check (size_bytes between 1 and 2097152),
  storage      text not null default 'db' check (storage in ('db', 'disk', 's3', 'cloudinary', 'azure')),
  object_key   text,
  data         bytea,
  created_at   timestamptz not null default now(),
  check ((storage = 'db' and data is not null) or (storage <> 'db' and object_key is not null))
);
create index homework_files_homework_idx on homework_files (homework_id);
select apply_tenant_policy('homework_files');

-- A file can only belong to homework of its own school (see migration 016).
alter table homework_files add constraint homework_files_homework_id_same_school
  foreign key (school_id, homework_id) references homework (school_id, id) deferrable initially deferred;
