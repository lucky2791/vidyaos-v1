-- 021 · A school's own logo, shown in the app and printed on its documents.
create table school_logos (
  school_id   uuid primary key references schools(id) on delete cascade,
  mime        text not null check (mime in ('image/png', 'image/jpeg')),
  data        bytea not null check (octet_length(data) <= 307200),
  updated_at  timestamptz not null default now()
);
select apply_tenant_policy('school_logos');
