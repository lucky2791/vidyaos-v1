-- 039 · Library stock audit, canteen pre-orders and sports achievements.

-- A stock audit: the librarian scans every copy on the shelf; whatever is neither scanned nor issued is missing.
create table library_audits (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  status      text not null default 'open' check (status in ('open', 'closed')),
  started_on  date not null,
  closed_on   date,
  started_by  uuid references users(id) on delete set null,
  missing     integer,
  created_at  timestamptz not null default now()
);
-- Only one audit can be running in a school.
create unique index library_audits_one_open_idx on library_audits (school_id) where status = 'open';
select apply_tenant_policy('library_audits');

create table library_audit_scans (
  audit_id    uuid not null references library_audits(id) on delete cascade,
  copy_id     uuid not null references library_copies(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  scanned_at  timestamptz not null default now(),
  primary key (audit_id, copy_id)
);
select apply_tenant_policy('library_audit_scans');

-- Canteen pre-orders placed for a day, worked through as a queue.
create table canteen_preorders (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  item_id     uuid not null references canteen_items(id) on delete cascade,
  qty         integer not null check (qty between 1 and 20),
  for_date    date not null,
  status      text not null default 'placed' check (status in ('placed', 'ready', 'collected', 'cancelled')),
  note        text not null default '',
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index canteen_preorders_day_idx on canteen_preorders (school_id, for_date, status);
select apply_tenant_policy('canteen_preorders');

-- Prizes and positions won by students, inside or outside school.
create table achievements (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  title        text not null,
  level        text not null default 'school' check (level in ('school', 'inter_school', 'district', 'state', 'national', 'international')),
  position     text not null default '',
  on_date      date not null,
  recorded_by  uuid references users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index achievements_student_idx on achievements (student_id, on_date desc);
select apply_tenant_policy('achievements');

-- A row can only point at rows of its own school (see migration 016).
alter table library_audits add constraint library_audits_school_id_key unique (school_id, id);
alter table canteen_preorders add constraint canteen_preorders_school_id_key unique (school_id, id);

alter table library_audits add constraint library_audits_started_by_same_school
  foreign key (school_id, started_by) references users (school_id, id) deferrable initially deferred;
alter table library_audit_scans add constraint library_audit_scans_audit_id_same_school
  foreign key (school_id, audit_id) references library_audits (school_id, id) deferrable initially deferred;
alter table library_audit_scans add constraint library_audit_scans_copy_id_same_school
  foreign key (school_id, copy_id) references library_copies (school_id, id) deferrable initially deferred;
alter table canteen_preorders add constraint canteen_preorders_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table canteen_preorders add constraint canteen_preorders_item_id_same_school
  foreign key (school_id, item_id) references canteen_items (school_id, id) deferrable initially deferred;
alter table canteen_preorders add constraint canteen_preorders_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table achievements add constraint achievements_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table achievements add constraint achievements_recorded_by_same_school
  foreign key (school_id, recorded_by) references users (school_id, id) deferrable initially deferred;

-- Parts of the product the school's own admin has switched off (the plan can leave more out).
alter table schools add column disabled_modules text[] not null default '{}';
