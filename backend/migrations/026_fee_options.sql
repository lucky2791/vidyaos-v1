-- 026 · Fees for individual students, standing concessions, and one collection for several bills.

-- A head charged to this student only (bus, hostel, an optional subject), on top
-- of the class amounts. It is billed whenever its head is billed.
create table student_fees (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  fee_head_id   uuid not null references fee_heads(id) on delete cascade,
  amount_paise  bigint not null check (amount_paise > 0),
  unique (student_id, fee_head_id)
);
select apply_tenant_policy('student_fees');
alter table student_fees add constraint student_fees_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table student_fees add constraint student_fees_fee_head_id_same_school
  foreign key (school_id, fee_head_id) references fee_heads (school_id, id) deferrable initially deferred;

-- A concession applied to every new bill (sibling, staff ward, scholarship).
-- No head means the whole bill. Value is percent (1-100) or paise.
create table student_concessions (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  fee_head_id  uuid references fee_heads(id) on delete cascade,
  kind         text not null check (kind in ('percent', 'flat')),
  value        int not null check (value > 0),
  reason       text not null,
  created_by   uuid references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100)
);
create unique index student_concessions_one_per_head on student_concessions (student_id, coalesce(fee_head_id, '00000000-0000-0000-0000-000000000000'::uuid));
select apply_tenant_policy('student_concessions');
alter table student_concessions add constraint student_concessions_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table student_concessions add constraint student_concessions_fee_head_id_same_school
  foreign key (school_id, fee_head_id) references fee_heads (school_id, id) deferrable initially deferred;
alter table student_concessions add constraint student_concessions_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;

-- Payments taken together share this and print on one receipt.
alter table payments add column batch_id uuid;
create index payments_batch_idx on payments (batch_id) where batch_id is not null;
