-- 023 · Pictures can be kept outside the database (server disk or cloud storage).
alter table school_logos add column storage text not null default 'db' check (storage in ('db', 'disk', 's3', 'cloudinary', 'azure'));
alter table school_logos add column object_key text;
alter table school_logos alter column data drop not null;
alter table school_logos add constraint school_logos_somewhere check ((storage = 'db' and data is not null) or (storage <> 'db' and object_key is not null));
