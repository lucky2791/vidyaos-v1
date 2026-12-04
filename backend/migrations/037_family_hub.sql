-- 037 · Family hub: career quiz, surveys, scholarship applications, school-store orders, flashcards, e-books.

create table career_results (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  scores      jsonb not null,
  top         text[] not null,
  taken_by    uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index career_results_student_idx on career_results (student_id, created_at desc);
select apply_tenant_policy('career_results');

create table surveys (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  title        text not null,
  description  text not null default '',
  questions    jsonb not null,
  closes_on    date not null,
  created_by   uuid references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (school_id, id)
);
select apply_tenant_policy('surveys');

create table survey_responses (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  survey_id     uuid not null references surveys(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  answers       jsonb not null,
  submitted_at  timestamptz not null default now(),
  unique (survey_id, user_id)
);
select apply_tenant_policy('survey_responses');

create table scholarship_applications (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  student_id        uuid not null references students(id) on delete cascade,
  applied_by        uuid references users(id) on delete set null,
  scheme            text not null,
  reason            text not null,
  status            text not null default 'applied' check (status in ('applied', 'approved', 'rejected')),
  discount_percent  int check (discount_percent between 1 and 100),
  decision_note     text,
  decided_by        uuid references users(id) on delete set null,
  decided_at        timestamptz,
  created_at        timestamptz not null default now()
);
create index scholarship_student_idx on scholarship_applications (student_id, created_at desc);
create index scholarship_status_idx on scholarship_applications (school_id, status, created_at);
select apply_tenant_policy('scholarship_applications');

-- School store: some items can be ordered by parents (uniform, books).
alter table store_items add column price_paise integer check (price_paise >= 0);
alter table store_items add column sellable boolean not null default false;

create table store_orders (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  placed_by     uuid references users(id) on delete set null,
  status        text not null default 'placed' check (status in ('placed', 'ready', 'collected', 'cancelled')),
  total_paise   bigint not null check (total_paise >= 0),
  created_at    timestamptz not null default now(),
  ready_at      timestamptz,
  collected_at  timestamptz,
  unique (school_id, id)
);
create index store_orders_status_idx on store_orders (school_id, status, created_at);
select apply_tenant_policy('store_orders');

create table store_order_lines (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  order_id     uuid not null references store_orders(id) on delete cascade,
  item_id      uuid not null references store_items(id) on delete restrict,
  qty          integer not null check (qty > 0),
  price_paise  integer not null check (price_paise >= 0)
);
create index store_order_lines_order_idx on store_order_lines (order_id);
select apply_tenant_policy('store_order_lines');

create table flashcards (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  class_id    uuid not null references classes(id) on delete cascade,
  subject     text not null,
  front       text not null,
  back        text not null,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (school_id, id)
);
create index flashcards_class_idx on flashcards (class_id, subject);
select apply_tenant_policy('flashcards');

create table flashcard_progress (
  student_id  uuid not null references students(id) on delete cascade,
  card_id     uuid not null references flashcards(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  box         smallint not null default 1 check (box between 1 and 5),
  due_on      date not null,
  primary key (student_id, card_id)
);
create index flashcard_progress_due_idx on flashcard_progress (student_id, due_on);
select apply_tenant_policy('flashcard_progress');

create table ebooks (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  class_id    uuid references classes(id) on delete cascade,
  subject     text not null default '',
  title       text not null,
  url         text not null check (url ~ '^https://'),
  added_by    uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index ebooks_class_idx on ebooks (school_id, class_id);
select apply_tenant_policy('ebooks');

-- A row can only point at rows of its own school (see migration 016).
alter table career_results add constraint career_results_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table career_results add constraint career_results_taken_by_same_school foreign key (school_id, taken_by) references users (school_id, id) deferrable initially deferred;
alter table surveys add constraint surveys_created_by_same_school foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table survey_responses add constraint survey_responses_survey_id_same_school foreign key (school_id, survey_id) references surveys (school_id, id) deferrable initially deferred;
alter table survey_responses add constraint survey_responses_user_id_same_school foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table scholarship_applications add constraint scholarship_applications_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table scholarship_applications add constraint scholarship_applications_applied_by_same_school foreign key (school_id, applied_by) references users (school_id, id) deferrable initially deferred;
alter table scholarship_applications add constraint scholarship_applications_decided_by_same_school foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table store_orders add constraint store_orders_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table store_orders add constraint store_orders_placed_by_same_school foreign key (school_id, placed_by) references users (school_id, id) deferrable initially deferred;
alter table store_order_lines add constraint store_order_lines_order_id_same_school foreign key (school_id, order_id) references store_orders (school_id, id) deferrable initially deferred;
alter table store_order_lines add constraint store_order_lines_item_id_same_school foreign key (school_id, item_id) references store_items (school_id, id) deferrable initially deferred;
alter table flashcards add constraint flashcards_class_id_same_school foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table flashcards add constraint flashcards_created_by_same_school foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table flashcard_progress add constraint flashcard_progress_student_id_same_school foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table flashcard_progress add constraint flashcard_progress_card_id_same_school foreign key (school_id, card_id) references flashcards (school_id, id) deferrable initially deferred;
alter table ebooks add constraint ebooks_class_id_same_school foreign key (school_id, class_id) references classes (school_id, id) deferrable initially deferred;
alter table ebooks add constraint ebooks_added_by_same_school foreign key (school_id, added_by) references users (school_id, id) deferrable initially deferred;
