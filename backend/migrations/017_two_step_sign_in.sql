-- 017 · Two-step sign-in with an authenticator app.
alter table users add column totp_secret text;            -- encrypted
alter table users add column totp_enabled_at timestamptz; -- null = not switched on
alter table users add column totp_last_step bigint;       -- a code is accepted once
