-- Roles for the platform (Ethersoftex) team. Used only for platform administrators;
-- those who already exist stay Super Admins.
alter table users add column if not exists platform_role text not null default 'owner'
  check (platform_role in ('owner', 'support', 'sales', 'accounts', 'technical', 'viewer'));
