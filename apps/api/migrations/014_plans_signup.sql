-- 014 · Plans managed by the platform admin, and schools that buy and set themselves up online.

create table plans (
  key               text primary key check (key ~ '^[a-z0-9_]{2,30}$'),
  name              text not null,
  tagline           text not null default '',
  features          text[] not null default '{}',
  price_paise       int not null default 0 check (price_paise >= 0),   -- per student per year, before GST
  min_yearly_paise  int not null default 0 check (min_yearly_paise >= 0),
  student_limit     int check (student_limit > 0),                     -- null = no limit
  trial_days        int not null default 0 check (trial_days between 0 and 365),
  is_public         boolean not null default false,                    -- shown on the website
  self_serve        boolean not null default false,                    -- can be started without talking to sales
  popular           boolean not null default false,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table plans enable row level security;
create policy platform_only on plans using (app_is_platform()) with check (app_is_platform());

-- Prices stay 0 until the platform admin sets them: nothing can be bought at a guessed price.
insert into plans (key, name, tagline, features, trial_days, student_limit, is_public, sort, popular) values
  ('trial', 'Trial', 'Try everything in Standard', array['All Standard features', 'Up to 100 students', 'Email and WhatsApp support'], 30, 100, true, 1, false),
  ('standard', 'Standard', 'For a single school', array['Students, attendance and fees with online payment', 'Circulars and push notifications', 'Parent and teacher app', 'Reports, roles and settings', 'CSV import and export', 'Onboarding help'], 0, null, true, 2, true),
  ('premium', 'Premium', 'For schools that want more help', array['Everything in Standard', 'Multi-campus dashboard', 'School colours on apps and receipts', 'Priority support', 'Data migration from old software', 'Staff training sessions', 'Early access to new modules'], 0, null, true, 3, false);

-- Prices set earlier on the billing screen carry over.
update plans p set price_paise = s.value::int from platform_settings s where s.key = 'billing.price.' || p.key and s.value ~ '^\d+$';
delete from platform_settings where key like 'billing.price.%';

alter table schools drop constraint if exists schools_plan_check;
alter table schools add constraint schools_plan_fk foreign key (plan) references plans(key);
alter table schools add column paid_until date;

-- A purchase from the website. The school is created only after the payment is verified.
create table signup_orders (
  id                  uuid primary key default gen_random_uuid(),
  plan_key            text not null references plans(key),
  cycle               text not null check (cycle in ('monthly', 'yearly', 'trial')),
  students            int not null check (students > 0),
  school              jsonb not null,
  admin_name          text not null,
  admin_email         text not null,
  admin_phone         text not null,
  password_hash       text not null,
  base_paise          int not null,
  gst_paise           int not null,
  amount_paise        int not null,
  gateway             text,
  gateway_order_id    text unique,
  gateway_payment_id  text unique,
  status              text not null default 'created' check (status in ('created', 'provisioned')),
  school_id           uuid references schools(id) on delete set null,
  utm                 jsonb not null default '{}',
  ip                  text,
  created_at          timestamptz not null default now(),
  paid_at             timestamptz
);
create index signup_orders_created_idx on signup_orders (created_at desc);
alter table signup_orders enable row level security;
create policy platform_only on signup_orders using (app_is_platform()) with check (app_is_platform());
