-- 034 · Store and assets, security patrol, hostel, health camp and exam incidents.

-- Store
create table store_items (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  name           text not null,
  unit           text not null default 'pcs',
  stock          integer not null default 0 check (stock >= 0),
  reorder_level  integer not null default 0 check (reorder_level >= 0),
  hazard         boolean not null default false,
  unique (school_id, name)
);
select apply_tenant_policy('store_items');

create table store_issues (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  item_id      uuid not null references store_items(id) on delete cascade,
  department   text not null,
  qty          integer not null check (qty > 0),
  received_by  text not null,
  issued_by    uuid references users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index store_issues_item_idx on store_issues (item_id, created_at desc);
select apply_tenant_policy('store_issues');

create table purchase_orders (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  number      text not null,
  vendor      text not null,
  ordered_on  date not null,
  status      text not null default 'open' check (status in ('open', 'partial', 'closed')),
  created_at  timestamptz not null default now(),
  unique (school_id, number)
);
select apply_tenant_policy('purchase_orders');

create table po_lines (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  po_id         uuid not null references purchase_orders(id) on delete cascade,
  item_name     text not null,
  ordered_qty   integer not null check (ordered_qty > 0),
  received_qty  integer not null default 0 check (received_qty >= 0),
  unit_paise    bigint not null default 0 check (unit_paise >= 0),
  check (received_qty <= ordered_qty)
);
create index po_lines_po_idx on po_lines (po_id);
select apply_tenant_policy('po_lines');

create table purchase_requests (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  item_name       text not null,
  qty             integer not null check (qty > 0),
  est_paise       bigint not null check (est_paise >= 0),
  needed_by       date,
  reason          text not null default '',
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by    uuid references users(id) on delete set null,
  decided_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);
select apply_tenant_policy('purchase_requests');

-- Assets and tickets
create table assets (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools(id) on delete cascade,
  tag             text not null,
  name            text not null,
  location        text not null default '',
  cost_paise      bigint not null check (cost_paise >= 0),
  purchased_on    date not null,
  warranty_until  date,
  status          text not null default 'in_use' check (status in ('in_use', 'repair', 'retired')),
  created_at      timestamptz not null default now(),
  unique (school_id, tag)
);
select apply_tenant_policy('assets');

create table asset_events (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  asset_id    uuid not null references assets(id) on delete cascade,
  note        text not null,
  cost_paise  bigint not null default 0 check (cost_paise >= 0),
  on_date     date not null,
  created_by  uuid references users(id) on delete set null
);
create index asset_events_asset_idx on asset_events (asset_id, on_date desc);
select apply_tenant_policy('asset_events');

create table maintenance_tickets (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  title       text not null,
  detail      text not null default '',
  asset_id    uuid references assets(id) on delete set null,
  source      text not null default 'manual' check (source in ('manual', 'asset', 'patrol')),
  status      text not null default 'open' check (status in ('open', 'done')),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
select apply_tenant_policy('maintenance_tickets');

-- Security patrol
create table patrol_checkpoints (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  name       text not null,
  sort       integer not null default 0,
  unique (school_id, name)
);
select apply_tenant_policy('patrol_checkpoints');

create table patrol_scans (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references schools(id) on delete cascade,
  checkpoint_id  uuid not null references patrol_checkpoints(id) on delete cascade,
  round_on       date not null,
  round_no       integer not null check (round_no > 0),
  scanned_by     uuid references users(id) on delete set null,
  scanned_at     timestamptz not null default now(),
  unique (checkpoint_id, round_on, round_no)
);
select apply_tenant_policy('patrol_scans');

-- Hostel
create table hostel_rooms (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  name       text not null,
  beds       integer not null check (beds between 1 and 12),
  unique (school_id, name)
);
select apply_tenant_policy('hostel_rooms');

create table hostel_allocations (
  student_id  uuid primary key references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  room_id     uuid not null references hostel_rooms(id) on delete cascade
);
create index hostel_allocations_room_idx on hostel_allocations (room_id);
select apply_tenant_policy('hostel_allocations');

create table mess_menu (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  on_date    date not null,
  meal       text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  items      text not null,
  unique (school_id, on_date, meal)
);
select apply_tenant_policy('mess_menu');

create table mess_skips (
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  on_date     date not null,
  meal        text not null check (meal in ('breakfast', 'lunch', 'dinner')),
  reason      text not null default 'skip' check (reason in ('skip', 'outpass', 'sick')),
  primary key (student_id, on_date, meal)
);
select apply_tenant_policy('mess_skips');

create table hostel_approved_visitors (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  name        text not null,
  relation    text not null
);
create index hostel_approved_student_idx on hostel_approved_visitors (student_id);
select apply_tenant_policy('hostel_approved_visitors');

create table hostel_visits (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  visitor_name  text not null,
  relation      text not null default '',
  approved      boolean not null,
  decision      text not null default 'allowed' check (decision in ('allowed', 'denied')),
  in_at         timestamptz not null default now(),
  out_at        timestamptz,
  logged_by     uuid references users(id) on delete set null
);
create index hostel_visits_day_idx on hostel_visits (school_id, in_at desc);
select apply_tenant_policy('hostel_visits');

-- Health camp and exam incidents
create table health_camps (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  name       text not null,
  camp_on    date not null,
  doctor     text not null default ''
);
select apply_tenant_policy('health_camps');

create table health_screenings (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  camp_id     uuid not null references health_camps(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  height_cm   numeric(5, 1) not null check (height_cm between 50 and 230),
  weight_kg   numeric(5, 1) not null check (weight_kg between 10 and 200),
  vision_l    text not null default '6/6',
  vision_r    text not null default '6/6',
  dental      text not null default 'Normal',
  referral    boolean not null default false,
  created_by  uuid references users(id) on delete set null,
  unique (camp_id, student_id)
);
select apply_tenant_policy('health_screenings');

create table exam_incidents (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  student_id    uuid not null references students(id) on delete cascade,
  exam_name     text not null,
  kind          text not null check (kind in ('chit', 'copying', 'device', 'talking', 'impersonation')),
  statement     text not null,
  witness       text not null default '',
  status        text not null default 'reported' check (status in ('reported', 'decided')),
  decision      text,
  reported_by   uuid references users(id) on delete set null,
  decided_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
select apply_tenant_policy('exam_incidents');

-- A row can only point at rows of its own school (see migration 016).
alter table store_items add constraint store_items_school_id_key unique (school_id, id);
alter table purchase_orders add constraint purchase_orders_school_id_key unique (school_id, id);
alter table assets add constraint assets_school_id_key unique (school_id, id);
alter table patrol_checkpoints add constraint patrol_checkpoints_school_id_key unique (school_id, id);
alter table hostel_rooms add constraint hostel_rooms_school_id_key unique (school_id, id);
alter table health_camps add constraint health_camps_school_id_key unique (school_id, id);
alter table store_issues add constraint store_issues_issued_by_same_school
  foreign key (school_id, issued_by) references users (school_id, id) deferrable initially deferred;
alter table purchase_requests add constraint purchase_requests_requested_by_same_school
  foreign key (school_id, requested_by) references users (school_id, id) deferrable initially deferred;
alter table purchase_requests add constraint purchase_requests_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table asset_events add constraint asset_events_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table maintenance_tickets add constraint maintenance_tickets_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table patrol_scans add constraint patrol_scans_scanned_by_same_school
  foreign key (school_id, scanned_by) references users (school_id, id) deferrable initially deferred;
alter table hostel_visits add constraint hostel_visits_logged_by_same_school
  foreign key (school_id, logged_by) references users (school_id, id) deferrable initially deferred;
alter table health_screenings add constraint health_screenings_created_by_same_school
  foreign key (school_id, created_by) references users (school_id, id) deferrable initially deferred;
alter table exam_incidents add constraint exam_incidents_reported_by_same_school
  foreign key (school_id, reported_by) references users (school_id, id) deferrable initially deferred;
alter table exam_incidents add constraint exam_incidents_decided_by_same_school
  foreign key (school_id, decided_by) references users (school_id, id) deferrable initially deferred;
alter table store_issues add constraint store_issues_item_id_same_school
  foreign key (school_id, item_id) references store_items (school_id, id) deferrable initially deferred;
alter table po_lines add constraint po_lines_po_id_same_school
  foreign key (school_id, po_id) references purchase_orders (school_id, id) deferrable initially deferred;
alter table asset_events add constraint asset_events_asset_id_same_school
  foreign key (school_id, asset_id) references assets (school_id, id) deferrable initially deferred;
alter table maintenance_tickets add constraint maintenance_tickets_asset_id_same_school
  foreign key (school_id, asset_id) references assets (school_id, id) deferrable initially deferred;
alter table patrol_scans add constraint patrol_scans_checkpoint_id_same_school
  foreign key (school_id, checkpoint_id) references patrol_checkpoints (school_id, id) deferrable initially deferred;
alter table hostel_allocations add constraint hostel_allocations_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table hostel_allocations add constraint hostel_allocations_room_id_same_school
  foreign key (school_id, room_id) references hostel_rooms (school_id, id) deferrable initially deferred;
alter table mess_skips add constraint mess_skips_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table hostel_approved_visitors add constraint hostel_approved_visitors_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table hostel_visits add constraint hostel_visits_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table health_screenings add constraint health_screenings_camp_id_same_school
  foreign key (school_id, camp_id) references health_camps (school_id, id) deferrable initially deferred;
alter table health_screenings add constraint health_screenings_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table exam_incidents add constraint exam_incidents_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['store.manage', 'security.patrol', 'hostel.manage', 'health.manage']
  where is_system and key in ('school_admin', 'principal') and not ('store.manage' = any(permissions));
