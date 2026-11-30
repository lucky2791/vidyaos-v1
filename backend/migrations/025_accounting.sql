-- 025 · Accounting: payments taken back, other income and expenses, offline plan payments.

-- A wrong entry, bounced cheque or refund. The payment row moves here, so every
-- total of money received stays right; the receipt number is never used again.
create table payment_reversals (
  id                  uuid primary key default gen_random_uuid(),
  school_id           uuid not null references schools(id) on delete cascade,
  payment_id          uuid not null unique,
  invoice_id          uuid not null references invoices(id) on delete restrict,
  student_id          uuid not null references students(id) on delete restrict,
  amount_paise        bigint not null check (amount_paise > 0),
  method              text not null,
  gateway             text,
  gateway_payment_id  text unique,
  reference           text,
  receipt_no          text not null,
  received_by         uuid references users(id) on delete set null,
  paid_at             timestamptz not null,
  kind                text not null check (kind in ('mistake', 'bounced', 'refunded')),
  reason              text not null,
  refund_method       text check (refund_method in ('upi', 'card', 'netbanking', 'cash', 'cheque', 'bank_transfer')),
  refund_reference    text,
  reversed_by         uuid references users(id) on delete set null,
  reversed_on         date not null,
  created_at          timestamptz not null default now()
);
create index payment_reversals_date_idx on payment_reversals (school_id, reversed_on);
select apply_tenant_policy('payment_reversals');
alter table payment_reversals add constraint payment_reversals_invoice_id_same_school
  foreign key (school_id, invoice_id) references invoices (school_id, id) deferrable initially deferred;
alter table payment_reversals add constraint payment_reversals_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table payment_reversals add constraint payment_reversals_received_by_same_school
  foreign key (school_id, received_by) references users (school_id, id) deferrable initially deferred;
alter table payment_reversals add constraint payment_reversals_reversed_by_same_school
  foreign key (school_id, reversed_by) references users (school_id, id) deferrable initially deferred;

-- Money that is not a student's fee: salaries, bills, donations, and so on.
create table account_entries (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  kind           text not null check (kind in ('income', 'expense')),
  voucher_no     text not null,
  entry_date     date not null,
  category       text not null,
  amount_paise   bigint not null check (amount_paise > 0),
  method         text not null check (method in ('upi', 'card', 'netbanking', 'cash', 'cheque', 'bank_transfer')),
  party          text not null default '',
  reference      text,
  note           text,
  created_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  cancelled_at   timestamptz,
  cancelled_by   uuid references users(id) on delete set null,
  cancel_reason  text,
  unique (school_id, voucher_no)
);
create index account_entries_date_idx on account_entries (school_id, entry_date);
select apply_tenant_policy('account_entries');
alter table account_entries add constraint account_entries_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table account_entries add constraint account_entries_cancelled_by_same_school
  foreign key (school_id, cancelled_by) references users (school_id, id) deferrable initially deferred;

-- A cancelled bill no longer blocks a new one for the same period.
alter table invoices drop constraint invoices_student_id_period_label_key;
create unique index invoices_student_period_live on invoices (student_id, period_label) where status <> 'cancelled';

-- Plan payments taken by cheque or bank transfer. recorded_by is a platform
-- administrator, who belongs to no school, so it carries no reference.
alter table subscription_payments add column method text;
alter table subscription_payments add column reference text;
alter table subscription_payments add column recorded_by uuid;
