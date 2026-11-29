-- 019 · Each school's own payment account, plan payments, and plan limits.

-- Parents' fees go to the school's own Razorpay account. Secrets are stored encrypted.
create table school_gateways (
  school_id       uuid primary key references schools(id) on delete cascade,
  key_id          text not null,
  key_secret      text not null,
  webhook_secret  text,
  updated_at      timestamptz not null default now()
);
select apply_tenant_policy('school_gateways');

-- What a school paid for its VidyaOS plan after signing up. Not a tax invoice.
create table subscription_payments (
  id                  uuid primary key default gen_random_uuid(),
  school_id           uuid not null references schools(id) on delete cascade,
  plan_key            text not null references plans(key),
  cycle               text not null check (cycle in ('monthly', 'yearly')),
  students            int not null check (students > 0),
  base_paise          int not null,
  gst_paise           int not null,
  amount_paise        int not null check (amount_paise > 0),
  gateway             text not null,
  gateway_order_id    text not null unique,
  gateway_payment_id  text unique,
  status              text not null default 'created' check (status in ('created', 'paid')),
  period_from         date,
  period_to           date,
  created_at          timestamptz not null default now(),
  paid_at             timestamptz
);
create index subscription_payments_school_idx on subscription_payments (school_id, created_at desc);
select apply_tenant_policy('subscription_payments');

-- The student limit of the current school's plan. (The plans table itself is
-- readable by the platform only.)
create or replace function app_student_limit() returns int
language sql stable security definer set search_path = public as
$$ select p.student_limit from schools s join plans p on p.key = s.plan where s.id = app_school_id() $$;
