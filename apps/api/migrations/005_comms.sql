-- 005 · Communication: circulars, read receipts, in-app notifications, web-push subscriptions.

create table circulars (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  title         text not null,
  body          text not null,
  audience      text not null default 'all' check (audience in ('all', 'parents', 'staff', 'classes')),
  class_ids     uuid[] not null default '{}',
  priority      text not null default 'normal' check (priority in ('normal', 'important', 'urgent')),
  created_by    uuid references users(id) on delete set null,
  published_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  check (audience <> 'classes' or cardinality(class_ids) > 0)
);
create index circulars_school_idx on circulars (school_id, published_at desc);
select apply_tenant_policy('circulars');

create table circular_reads (
  circular_id  uuid not null references circulars(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  school_id    uuid not null references schools(id) on delete cascade,
  read_at      timestamptz not null default now(),
  primary key (circular_id, user_id)
);
select apply_tenant_policy('circular_reads');

create table notifications (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text not null,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on notifications (user_id, created_at desc);
select apply_tenant_policy('notifications');

create table push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index push_subscriptions_user_idx on push_subscriptions (user_id);
select apply_tenant_policy('push_subscriptions');
