-- 020 · What a plan leaves out, and tax invoices for plan payments.

-- Listed modules are not part of the plan. Empty means everything is included,
-- so existing plans and schools do not change.
alter table plans add column excluded_modules text[] not null default '{}';

-- A copy of everything printed, so a later change of address or price does not alter an issued invoice.
create table platform_invoices (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete restrict,
  number      text not null unique,
  source      text not null check (source in ('signup', 'renewal')),
  source_id   uuid not null,
  issued_on   date not null,
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  unique (source, source_id)
);
create index platform_invoices_school_idx on platform_invoices (school_id, issued_on desc);
select apply_tenant_policy('platform_invoices');
