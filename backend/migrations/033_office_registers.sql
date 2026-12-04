-- 033 · Office registers: calls, lost and found, petty cash, fuel log, staff documents, appraisals, expense claims, training.

create table call_logs (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  caller      text not null,
  phone       text not null default '',
  purpose     text not null check (purpose in ('admission', 'fees', 'transport', 'complaint', 'other')),
  status      text not null default 'done' check (status in ('done', 'lead', 'later', 'missed')),
  note        text not null default '',
  logged_by   uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index call_logs_day_idx on call_logs (school_id, created_at desc);
select apply_tenant_policy('call_logs');

create table lost_reports (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  description  text not null,
  reporter     text not null,
  phone        text not null default '',
  reported_on  date not null,
  closed       boolean not null default false,
  created_at   timestamptz not null default now()
);
select apply_tenant_policy('lost_reports');

create table found_items (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  description  text not null,
  place        text not null default '',
  found_on     date not null,
  status       text not null default 'unclaimed' check (status in ('unclaimed', 'owner_told', 'claimed')),
  claimed_by   text,
  created_by   uuid references users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index found_items_status_idx on found_items (school_id, status);
select apply_tenant_policy('found_items');

create table petty_cash (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  kind          text not null check (kind in ('spend', 'topup')),
  head          text not null,
  amount_paise  bigint not null check (amount_paise > 0),
  bill_ref      text,
  note          text not null default '',
  entry_date    date not null,
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (kind = 'topup' or bill_ref is not null)
);
create index petty_cash_date_idx on petty_cash (school_id, entry_date desc);
select apply_tenant_policy('petty_cash');

create table vehicle_logs (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  vehicle_no    text not null,
  kind          text not null check (kind in ('fuel', 'service')),
  on_date       date not null,
  odometer_km   integer not null check (odometer_km >= 0),
  litres        numeric(8, 2) check (litres is null or litres > 0),
  amount_paise  bigint not null check (amount_paise >= 0),
  note          text not null default '',
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (kind = 'service' or litres is not null)
);
create index vehicle_logs_vehicle_idx on vehicle_logs (school_id, vehicle_no, on_date desc);
select apply_tenant_policy('vehicle_logs');

create table staff_documents (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,
  expires_on  date,
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index staff_documents_expiry_idx on staff_documents (school_id, expires_on);
select apply_tenant_policy('staff_documents');

create table appraisals (
  id               uuid primary key default gen_random_uuid(),
  school_id        uuid not null references schools(id) on delete cascade,
  user_id          uuid not null references users(id) on delete cascade,
  period           text not null,
  goals            jsonb not null default '[]',
  self_rating      numeric(2, 1) check (self_rating between 1 and 5),
  teacher_comment  text,
  status           text not null default 'draft' check (status in ('draft', 'shared', 'signed')),
  reviewer_id      uuid references users(id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (user_id, period)
);
select apply_tenant_policy('appraisals');

create table expense_claims (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  kind          text not null,
  purpose       text not null,
  amount_paise  bigint not null check (amount_paise > 0),
  claim_date    date not null,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by    uuid references users(id) on delete set null,
  decided_at    timestamptz,
  created_at    timestamptz not null default now()
);
create index expense_claims_user_idx on expense_claims (user_id, claim_date desc);
select apply_tenant_policy('expense_claims');

create table training_records (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  title         text not null,
  hours         numeric(5, 2) not null check (hours > 0),
  status        text not null default 'in_progress' check (status in ('in_progress', 'done')),
  completed_on  date,
  created_at    timestamptz not null default now()
);
create index training_user_idx on training_records (user_id, created_at desc);
select apply_tenant_policy('training_records');

-- A row can only point at rows of its own school (see migration 016).
alter table call_logs add constraint call_logs_logged_by_same_school
  foreign key (school_id, logged_by) references users (school_id, id) deferrable initially deferred;
alter table found_items add constraint found_items_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table petty_cash add constraint petty_cash_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table vehicle_logs add constraint vehicle_logs_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table staff_documents add constraint staff_documents_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table appraisals add constraint appraisals_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table appraisals add constraint appraisals_reviewer_id_same_school
  foreign key (school_id, reviewer_id) references users (school_id, id) deferrable initially deferred;
alter table expense_claims add constraint expense_claims_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table expense_claims add constraint expense_claims_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table training_records add constraint training_records_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['office.manage', 'pettycash.manage']
  where is_system and key in ('school_admin', 'principal') and not ('office.manage' = any(permissions));
