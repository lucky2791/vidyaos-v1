-- 031 · School library: books, physical copies and loans (students only).

create table library_books (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  isbn         text,
  title        text not null,
  author       text not null default '',
  publisher    text not null default '',
  category     text not null default '',
  shelf        text not null default '',
  price_paise  bigint not null default 0 check (price_paise >= 0),
  created_at   timestamptz not null default now()
);
create index library_books_school_idx on library_books (school_id, lower(title));
select apply_tenant_policy('library_books');

create table library_copies (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  book_id       uuid not null references library_books(id) on delete cascade,
  accession_no  text not null,
  status        text not null default 'available' check (status in ('available', 'issued', 'lost')),
  unique (school_id, accession_no)
);
create index library_copies_book_idx on library_copies (book_id);
select apply_tenant_policy('library_copies');

create table library_loans (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  copy_id       uuid not null references library_copies(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  issued_on     date not null,
  due_on        date not null,
  returned_on   date,
  renewals      integer not null default 0,
  fine_paise    bigint not null default 0 check (fine_paise >= 0),
  fine_status   text not null default 'none' check (fine_status in ('none', 'due', 'paid', 'waived')),
  issued_by     uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (due_on >= issued_on)
);
-- A copy can be out on only one loan at a time.
create unique index library_loans_open_copy_idx on library_loans (copy_id) where returned_on is null;
create index library_loans_student_idx on library_loans (student_id, issued_on desc);
create index library_loans_open_idx on library_loans (school_id, due_on) where returned_on is null;
select apply_tenant_policy('library_loans');

-- A row can only point at rows of its own school (see migration 016).
alter table library_books add constraint library_books_school_id_key unique (school_id, id);
alter table library_copies add constraint library_copies_school_id_key unique (school_id, id);

alter table library_copies add constraint library_copies_book_id_same_school
  foreign key (school_id, book_id) references library_books (school_id, id) deferrable initially deferred;
alter table library_loans add constraint library_loans_copy_id_same_school
  foreign key (school_id, copy_id) references library_copies (school_id, id) deferrable initially deferred;
alter table library_loans add constraint library_loans_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table library_loans add constraint library_loans_issued_by_same_school
  foreign key (school_id, issued_by) references users (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['library.manage']
  where is_system and key in ('school_admin', 'principal') and not ('library.manage' = any(permissions));
