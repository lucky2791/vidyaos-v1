-- 012 · Platform integrations (API keys set by the platform admin) and AI usage per school.

create table platform_settings (
  key         text primary key,
  value       text not null,          -- secrets are stored encrypted
  updated_by  uuid references users(id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table platform_settings enable row level security;
create policy platform_only on platform_settings using (app_is_platform()) with check (app_is_platform());

create table ai_usage (
  school_id  uuid not null references schools(id) on delete cascade,
  month      text not null check (month ~ '^\d{4}-\d{2}$'),
  requests   int not null default 0,
  primary key (school_id, month)
);
select apply_tenant_policy('ai_usage');
