-- 022 · A school's own web address, for example "kvp" in kvp.vidyaos.in.
alter table schools add column subdomain text unique
  check (subdomain ~ '^[a-z0-9]([a-z0-9-]{1,28}[a-z0-9])$');
