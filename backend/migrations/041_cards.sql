-- 041 · Each school's own identity and admit cards: the design, people's photographs and the date sheet.

-- One design per kind of card. The shape of `design` is checked by the API (modules/cards/design.ts).
create table card_designs (
  school_id   uuid not null references schools(id) on delete cascade,
  kind        text not null check (kind in ('student', 'staff', 'admit')),
  design      jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (school_id, kind)
);
select apply_tenant_policy('card_designs');

-- The photograph printed on a person's cards. Kept where the school's other pictures are kept.
create table person_photos (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid references students(id) on delete cascade,
  user_id     uuid references users(id) on delete cascade,
  mime        text not null,
  storage     text not null default 'db' check (storage in ('db', 'disk', 's3', 'cloudinary', 'azure')),
  object_key  text,
  data        bytea,
  updated_at  timestamptz not null default now(),
  check (num_nonnulls(student_id, user_id) = 1),
  check ((storage = 'db' and data is not null) or (storage <> 'db' and object_key is not null))
);
create unique index person_photos_student_uq on person_photos (student_id) where student_id is not null;
create unique index person_photos_user_uq on person_photos (user_id) where user_id is not null;
select apply_tenant_policy('person_photos');

-- A row can only point at rows of its own school (see migration 016).
alter table person_photos add constraint person_photos_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table person_photos add constraint person_photos_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;

-- The date sheet, printed on admit cards.
alter table exam_papers add column exam_date  date;
alter table exam_papers add column start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
alter table exam_papers add column end_time   text check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
