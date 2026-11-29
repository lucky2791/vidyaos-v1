-- 001 · Platform: tenants (schools), users, roles, auth tokens, settings, audit, counters, outbox.
-- Every tenant table carries school_id and is protected by row-level security (RLS).
-- The API connects as role `vidya_app` (no BYPASSRLS). Each request sets:
--   app.school_id  → the tenant of the signed-in user
--   app.user_id    → the signed-in user
--   app.platform   → 'on' only for system work (login lookup, worker, super-admin)

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create or replace function app_school_id() returns uuid language sql stable as
$$ select nullif(current_setting('app.school_id', true), '')::uuid $$;

create or replace function app_user_id() returns uuid language sql stable as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create or replace function app_is_platform() returns boolean language sql stable as
$$ select coalesce(current_setting('app.platform', true), '') = 'on' $$;

-- Adds the standard tenant-isolation policy to a table that has a school_id column.
create or replace function apply_tenant_policy(tbl regclass) returns void language plpgsql as $$
begin
  execute format('alter table %s enable row level security', tbl);
  execute format('drop policy if exists tenant_isolation on %s', tbl);
  execute format(
    'create policy tenant_isolation on %s using (school_id = app_school_id() or app_is_platform())
       with check (school_id = app_school_id() or app_is_platform())', tbl);
end $$;

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ── Schools (tenants) ───────────────────────────────────────────────────────
create table schools (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9-]{3,20}$'),
  name          text not null,
  board         text not null default 'CBSE',
  city          text,
  state         text,
  address       text,
  phone         text,
  email         text,
  brand_color   text not null default '#2D5BFF',
  plan          text not null default 'standard' check (plan in ('trial', 'standard', 'premium')),
  status        text not null default 'active' check (status in ('active', 'suspended')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger schools_touch before update on schools for each row execute function touch_updated_at();
alter table schools enable row level security;
create policy school_self on schools using (id = app_school_id() or app_is_platform())
  with check (app_is_platform() or id = app_school_id());

-- ── Roles & users ───────────────────────────────────────────────────────────
create table roles (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  key          text not null check (key ~ '^[a-z_]{2,40}$'),
  name         text not null,
  description  text,
  permissions  text[] not null default '{}',
  is_system    boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (school_id, key)
);
select apply_tenant_policy('roles');

create table users (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid references schools(id) on delete cascade,   -- null = platform (Ethersoftex) admin
  role_id         uuid references roles(id) on delete restrict,
  name            text not null,
  email           text,
  phone           text,
  password_hash   text,
  designation     text,
  is_platform_admin boolean not null default false,
  status          text not null default 'active' check (status in ('active', 'disabled')),
  last_login_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (email is not null or phone is not null),
  check (is_platform_admin or (school_id is not null and role_id is not null))
);
create unique index users_email_uq on users (coalesce(school_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(email)) where email is not null;
create unique index users_phone_uq on users (coalesce(school_id, '00000000-0000-0000-0000-000000000000'::uuid), phone) where phone is not null;
create index users_school_idx on users (school_id);
create trigger users_touch before update on users for each row execute function touch_updated_at();
alter table users enable row level security;
create policy users_isolation on users
  using (school_id = app_school_id() or id = app_user_id() or app_is_platform())
  with check (school_id = app_school_id() or app_is_platform());

-- Refresh tokens and OTP codes hold no school data and are only reached through
-- server code paths, so they are not tenant-scoped.
create table refresh_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  token_hash  text not null unique,
  user_agent  text,
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  replaced_by uuid,
  created_at  timestamptz not null default now()
);
create index refresh_tokens_user_idx on refresh_tokens (user_id);

create table otp_codes (
  id           uuid primary key default gen_random_uuid(),
  phone        text not null,
  code_hash    text not null,
  attempts     int not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index otp_codes_phone_idx on otp_codes (phone, created_at desc);

-- ── Settings (values per school; definitions + defaults live in code) ─────────
create table settings (
  school_id   uuid not null references schools(id) on delete cascade,
  key         text not null,
  value       jsonb not null,
  updated_by  uuid references users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (school_id, key)
);
select apply_tenant_policy('settings');

-- ── Counters (receipt / invoice numbers, gap-free per school) ─────────────────
create table counters (
  school_id uuid not null references schools(id) on delete cascade,
  key       text not null,
  value     bigint not null default 0,
  primary key (school_id, key)
);
select apply_tenant_policy('counters');

create or replace function next_number(p_school uuid, p_key text) returns bigint language sql as $$
  insert into counters (school_id, key, value) values (p_school, p_key, 1)
  on conflict (school_id, key) do update set value = counters.value + 1
  returning value
$$;

-- ── Audit log (append-only for the app role) ─────────────────────────────────
create table audit_log (
  id          bigserial primary key,
  school_id   uuid references schools(id) on delete cascade,
  user_id     uuid references users(id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  meta        jsonb not null default '{}',
  ip          text,
  created_at  timestamptz not null default now()
);
create index audit_log_school_idx on audit_log (school_id, created_at desc);
alter table audit_log enable row level security;
create policy audit_isolation on audit_log
  using (school_id = app_school_id() or app_is_platform())
  with check (school_id is not distinct from app_school_id() or app_is_platform());

-- ── Outbox (background jobs: push, notifications, scheduled fee jobs) ─────────
create table outbox (
  id          bigserial primary key,
  school_id   uuid references schools(id) on delete cascade,
  kind        text not null,
  payload     jsonb not null default '{}',
  status      text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts    int not null default 0,
  last_error  text,
  run_after   timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  done_at     timestamptz
);
create index outbox_pending_idx on outbox (run_after) where status = 'pending';
alter table outbox enable row level security;
create policy outbox_isolation on outbox
  using (school_id = app_school_id() or app_is_platform())
  with check (school_id = app_school_id() or app_is_platform());
