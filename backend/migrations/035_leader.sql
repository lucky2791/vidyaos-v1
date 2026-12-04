-- 035 · Leadership: compliance tracker and parent / staff feedback (for the sentiment view). The board pack is built from existing data.

create table compliance_items (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  title       text not null,
  category    text not null check (category in ('safety', 'statutory', 'academic', 'hr', 'finance')),
  due_on      date not null,
  done_on     date,
  owner       text not null default '',
  note        text not null default '',
  created_at  timestamptz not null default now(),
  unique (school_id, id)
);
create index compliance_due_idx on compliance_items (school_id, due_on);
select apply_tenant_policy('compliance_items');

create table feedback_entries (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  source      text not null check (source in ('parent', 'staff')),
  student_id  uuid references students(id) on delete set null,
  category    text not null check (category in ('teaching', 'fees', 'transport', 'canteen', 'safety', 'communication', 'other')),
  rating      smallint not null check (rating between 1 and 5),
  body        text not null default '',
  sentiment   text not null check (sentiment in ('positive', 'neutral', 'negative')),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (school_id, id)
);
create index feedback_school_idx on feedback_entries (school_id, created_at desc);
select apply_tenant_policy('feedback_entries');

-- A row can only point at rows of its own school (see migration 016).
alter table feedback_entries add constraint feedback_entries_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table feedback_entries add constraint feedback_entries_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['leader.read', 'compliance.manage']
  where is_system and key in ('school_admin', 'principal') and not ('leader.read' = any(permissions));
