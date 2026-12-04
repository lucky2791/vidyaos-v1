-- 032 · Sports and activities (houses, clubs, fixtures) and the school canteen.

create table houses (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  name       text not null,
  color      text not null default '#2d5bff',
  unique (school_id, name)
);
select apply_tenant_policy('houses');

create table house_members (
  student_id uuid primary key references students(id) on delete cascade,
  school_id  uuid not null references schools(id) on delete cascade,
  house_id   uuid not null references houses(id) on delete cascade
);
create index house_members_house_idx on house_members (house_id);
select apply_tenant_policy('house_members');

create table house_points (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references schools(id) on delete cascade,
  house_id    uuid not null references houses(id) on delete cascade,
  student_id  uuid references students(id) on delete set null,
  points      integer not null check (points between 1 and 100),
  reason      text not null,
  event       text not null default '',
  awarded_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index house_points_house_idx on house_points (house_id);
select apply_tenant_policy('house_points');

create table clubs (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  name       text not null,
  coach_id   uuid references users(id) on delete set null,
  venue      text not null default '',
  schedule   text not null default '',
  unique (school_id, name)
);
select apply_tenant_policy('clubs');

create table club_members (
  club_id     uuid not null references clubs(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  primary key (club_id, student_id)
);
select apply_tenant_policy('club_members');

create table club_attendance (
  club_id     uuid not null references clubs(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  school_id   uuid not null references schools(id) on delete cascade,
  on_date     date not null,
  status      text not null check (status in ('P', 'A', 'L')),
  primary key (club_id, student_id, on_date)
);
select apply_tenant_policy('club_attendance');

create table fixtures (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  title      text not null,
  kind       text not null default 'match' check (kind in ('match', 'event')),
  on_date    date not null,
  venue      text not null default '',
  opponent   text not null default '',
  result     text,
  created_at timestamptz not null default now()
);
create index fixtures_date_idx on fixtures (school_id, on_date);
select apply_tenant_policy('fixtures');

create table canteen_items (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references schools(id) on delete cascade,
  name         text not null,
  category     text not null default 'Snacks',
  price_paise  bigint not null check (price_paise >= 0),
  allergen     text not null default '',
  stock        integer not null default 0 check (stock >= 0),
  available    boolean not null default true,
  healthy      boolean not null default false,
  unique (school_id, name)
);
select apply_tenant_policy('canteen_items');

create table canteen_sales (
  id            uuid primary key default gen_random_uuid(),
  school_id     uuid not null references schools(id) on delete cascade,
  item_id       uuid not null references canteen_items(id) on delete cascade,
  qty           integer not null check (qty between 1 and 100),
  amount_paise  bigint not null check (amount_paise >= 0),
  method        text not null check (method in ('cash', 'wallet')),
  sold_on       date not null,
  sold_by       uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index canteen_sales_day_idx on canteen_sales (school_id, sold_on);
select apply_tenant_policy('canteen_sales');

-- A row can only point at rows of its own school (see migration 016).
alter table houses add constraint houses_school_id_key unique (school_id, id);
alter table clubs add constraint clubs_school_id_key unique (school_id, id);
alter table canteen_items add constraint canteen_items_school_id_key unique (school_id, id);

alter table house_members add constraint house_members_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table house_members add constraint house_members_house_id_same_school
  foreign key (school_id, house_id) references houses (school_id, id) deferrable initially deferred;
alter table house_points add constraint house_points_house_id_same_school
  foreign key (school_id, house_id) references houses (school_id, id) deferrable initially deferred;
alter table house_points add constraint house_points_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table house_points add constraint house_points_awarded_by_same_school
  foreign key (school_id, awarded_by) references users (school_id, id) deferrable initially deferred;
alter table clubs add constraint clubs_coach_id_same_school
  foreign key (school_id, coach_id) references users (school_id, id) deferrable initially deferred;
alter table club_members add constraint club_members_club_id_same_school
  foreign key (school_id, club_id) references clubs (school_id, id) deferrable initially deferred;
alter table club_members add constraint club_members_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table club_attendance add constraint club_attendance_club_id_same_school
  foreign key (school_id, club_id) references clubs (school_id, id) deferrable initially deferred;
alter table club_attendance add constraint club_attendance_student_id_same_school
  foreign key (school_id, student_id) references students (school_id, id) deferrable initially deferred;
alter table canteen_sales add constraint canteen_sales_item_id_same_school
  foreign key (school_id, item_id) references canteen_items (school_id, id) deferrable initially deferred;
alter table canteen_sales add constraint canteen_sales_sold_by_same_school
  foreign key (school_id, sold_by) references users (school_id, id) deferrable initially deferred;

update roles set permissions = permissions || array['sports.manage', 'canteen.manage']
  where is_system and key in ('school_admin', 'principal') and not ('sports.manage' = any(permissions));
update roles set permissions = permissions || array['sports.manage']
  where is_system and key = 'teacher' and not ('sports.manage' = any(permissions));
