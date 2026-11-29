# Multi-tenancy

## How it works today

- One database; a school is a row in `schools`; school tables carry `school_id`.
- The API connects as `vidya_app`, which cannot bypass row-level security. Migrations use the owner role.
- `db.tenant(ctx, ...)` sets `app.school_id` for one transaction; policies allow only that school.
- `db.system(...)` sets `app.platform = on`, which opens every school. It is used for sign-in, the worker, website signup, payment webhooks and the platform console.
- Users belong to one school; the same phone or email can have one account per school.
- The dashboard cache is keyed by school. Jobs carry `school_id` and run inside that school.
- Provisioning creates the school, system roles, academic year and admin in one transaction.
- Lifecycle states: `active`, `suspended`.
- Branding: a colour setting per school. No logo upload.

## Gaps

| Gap | Consequence | Plan |
| --- | --- | --- |
| `audit_log.user_id` has no same-school key (a platform admin is recorded there) | None for school data; all other references are enforced since migration 016 | Keep the test that lists exceptions |
| `db.system` is available to any route | One mistake opens all schools | Limit it to named platform services; test that school routes never use it |
| `otp_codes` and `refresh_tokens` have no row security | Acceptable only while no route exposes them | Keep access in the identity service |
| The platform flag is a session setting the app role can set | An SQL injection would open all schools | Keep SQL parameterised; consider a separate database role for platform work |
| No tenant offboarding | Data stays for ever; DPDP requests cannot be served | Export, then delete with a retention period |
| No per-school limits | One large school can affect others | Entitlements and per-school rate limits |

## Rules for new code

1. A school table has `school_id`, a policy via `apply_tenant_policy`, and foreign keys that include `school_id`.
2. School routes use `withTenant`. Using `db.system` needs a stated reason.
3. Any id from a client is looked up inside the tenant transaction before it is stored.
4. Cache keys and job payloads include the school.
5. Each new module adds a test that a second school cannot read or change its rows.
