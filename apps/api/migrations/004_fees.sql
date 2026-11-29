-- 004 · Fees: heads, structures per class, invoices, online orders, payments and receipts.
-- All money is stored in paise (bigint) to avoid rounding errors.

create table fee_heads (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  name        text not null,
  code        text not null check (code ~ '^[A-Z0-9_]{2,20}$'),
  frequency   text not null default 'monthly' check (frequency in ('monthly', 'quarterly', 'annual', 'one_time')),
  is_active   boolean not null default true,
  unique (school_id, code)
);
select apply_tenant_policy('fee_heads');

create table fee_structures (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  academic_year_id  uuid not null references academic_years(id) on delete cascade,
  class_id          uuid not null references classes(id) on delete cascade,
  fee_head_id       uuid not null references fee_heads(id) on delete cascade,
  amount_paise      bigint not null check (amount_paise >= 0),
  unique (academic_year_id, class_id, fee_head_id)
);
select apply_tenant_policy('fee_structures');

create table invoices (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  student_id      uuid not null references students(id) on delete cascade,
  number          text not null,
  period_label    text not null,
  issue_date      date not null,
  due_date        date not null,
  subtotal_paise  bigint not null check (subtotal_paise >= 0),
  late_fee_paise  bigint not null default 0 check (late_fee_paise >= 0),
  discount_paise  bigint not null default 0 check (discount_paise >= 0),
  paid_paise      bigint not null default 0 check (paid_paise >= 0),
  status          text not null default 'due' check (status in ('due', 'partial', 'paid', 'overdue', 'cancelled')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (school_id, number),
  unique (student_id, period_label)
);
create index invoices_status_idx on invoices (school_id, status, due_date);
create trigger invoices_touch before update on invoices for each row execute function touch_updated_at();
select apply_tenant_policy('invoices');

create table invoice_lines (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  invoice_id    uuid not null references invoices(id) on delete cascade,
  fee_head_id   uuid references fee_heads(id) on delete set null,
  description   text not null,
  amount_paise  bigint not null check (amount_paise >= 0)
);
create index invoice_lines_invoice_idx on invoice_lines (invoice_id);
select apply_tenant_policy('invoice_lines');

-- An online checkout attempt (gateway order). Becomes a payment once verified.
create table payment_orders (
  id                uuid primary key default gen_random_uuid(),
  school_id         uuid not null references schools(id) on delete cascade,
  invoice_id        uuid not null references invoices(id) on delete cascade,
  amount_paise      bigint not null check (amount_paise > 0),
  gateway           text not null,
  gateway_order_id  text not null unique,
  status            text not null default 'created' check (status in ('created', 'paid', 'failed')),
  created_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now()
);
select apply_tenant_policy('payment_orders');

create table payments (
  id                  uuid primary key default gen_random_uuid(),
  school_id           uuid not null references schools(id) on delete cascade,
  invoice_id          uuid not null references invoices(id) on delete restrict,
  student_id          uuid not null references students(id) on delete restrict,
  amount_paise        bigint not null check (amount_paise > 0),
  method              text not null check (method in ('upi', 'card', 'netbanking', 'cash', 'cheque', 'bank_transfer')),
  gateway             text,
  gateway_payment_id  text unique,
  reference           text,
  receipt_no          text not null,
  received_by         uuid references users(id) on delete set null,
  paid_at             timestamptz not null default now(),
  unique (school_id, receipt_no)
);
create index payments_school_paid_idx on payments (school_id, paid_at desc);
create index payments_invoice_idx on payments (invoice_id);
select apply_tenant_policy('payments');
