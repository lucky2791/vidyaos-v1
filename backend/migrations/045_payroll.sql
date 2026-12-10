-- 045 · Staff salary: what each person is paid, the school's late rule, and the payslips given.

create table payroll_rules (
  school_id      uuid primary key references schools(id) on delete cascade,
  -- This many late marks cost one day's pay; 0 means lateness costs nothing.
  lates_per_day  int not null default 0 check (lates_per_day between 0 and 10)
);
select apply_tenant_policy('payroll_rules');

create table staff_salaries (
  school_id     uuid not null references schools(id) on delete cascade,
  user_id       uuid primary key references users(id) on delete cascade,
  -- Monthly [{name, amountPaise}].
  earnings      jsonb not null,
  deductions    jsonb not null default '[]',
  bank_account  text,
  bank_ifsc     text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
select apply_tenant_policy('staff_salaries');

-- Only finalised pay is stored; until then it is worked out from attendance each time.
create table payslips (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  user_id           uuid not null references users(id) on delete cascade,
  month             text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  earnings          jsonb not null,
  deductions        jsonb not null,
  claims            jsonb not null default '[]',
  counts            jsonb not null,
  gross_paise       bigint not null,
  lop_days          numeric(4, 1) not null,
  lop_paise         bigint not null,
  adjustment_paise  bigint not null default 0,
  note              text not null default '',
  net_paise         bigint not null check (net_paise >= 0),
  finalised_by      uuid references users(id) on delete set null,
  finalised_at      timestamptz not null default now(),
  unique (user_id, month),
  unique (school_id, id)
);
create index payslips_month_idx on payslips (school_id, month);
select apply_tenant_policy('payslips');

-- A claim paid with a payslip is not paid twice.
alter table expense_claims add column payslip_id uuid references payslips(id) on delete set null;

-- A row can only point at rows of its own school (see migration 016).
alter table staff_salaries add constraint staff_salaries_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table payslips add constraint payslips_user_id_same_school
  foreign key (school_id, user_id) references users (school_id, id) deferrable initially deferred;
alter table payslips add constraint payslips_finalised_by_same_school
  foreign key (school_id, finalised_by) references users (school_id, id) deferrable initially deferred;
alter table expense_claims add constraint expense_claims_payslip_id_same_school
  foreign key (school_id, payslip_id) references payslips (school_id, id) deferrable initially deferred;
