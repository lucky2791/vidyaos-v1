-- 900 · Privileges for the application role. Runs last on every migrate, so new tables are covered.
-- The role itself is created by the migrate script (it needs the password from the environment).

grant usage on schema public to vidya_app;
grant select, insert, update, delete on all tables in schema public to vidya_app;
grant usage, select on all sequences in schema public to vidya_app;
grant execute on all functions in schema public to vidya_app;

-- The audit log is append-only for the app.
revoke update, delete on audit_log from vidya_app;
