-- 018 · Demo requests from the website, kept so none is lost when email is not set up.
-- Contact details of people who asked to be called: platform only.
create table demo_leads (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  role          text not null,
  school        text not null,
  city          text not null,
  students      text not null default '',
  phone         text not null,
  email         text not null default '',
  call_time     text not null default '',
  message       text not null default '',
  utm_source    text not null default '',
  utm_medium    text not null default '',
  utm_campaign  text not null default '',
  landing_page  text not null default '',
  referrer      text not null default '',
  status        text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'won', 'lost')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index demo_leads_created_idx on demo_leads (created_at desc);
alter table demo_leads enable row level security;
create policy platform_only on demo_leads using (app_is_platform()) with check (app_is_platform());
