# Security audit

Date of audit: 29 Nov 2026. Method: reading the code, inspecting the database catalogue, and running requests against a freshly seeded **local test database**. The live database was not touched.

Evidence labels:

- **Proven**: reproduced by running requests or SQL.
- **Code**: seen in the code, not reproduced.

This is an internal review, not a penetration test. The findings below describe the code **as audited**.

## Status after Phase 0 (30 Nov 2026)

Tests for the fixed items are in `backend/test/hardening.test.ts`.

| Finding | Status |
| --- | --- |
| C1 free fee payment | **Fixed.** Test gateway needs `FEE_TEST_PAYMENTS=true` and is always off in production |
| C2 erasing a remote database | **Fixed** for reset and demo seed (`ALLOW_REMOTE_DATA_LOSS=yes` overrides) |
| C3 one Razorpay account | **Fixed** (Phase 2): each school adds its own keys; platform keys are used for plan payments only |
| H1 role escalation | **Fixed** |
| H2 cross-school ids | **Fixed** in the app, and (Phase 1) the database refuses it: migration 016 |
| H3 sign-in limit bypass | **Fixed.** `TRUST_PROXY` must match the deployment; account lock after 10 wrong passwords (counted per server) |
| H4 double job | **Fixed** with a 10 minute lease |
| H5 plans not enforced | **Fixed** (Phase 2): student limit, grace period, then read-only |
| H6 billing lifecycle | **Partly fixed**: a school can renew or change plan and sees its payments. Still no automatic renewal, reminders, GST tax invoice or refunds |
| M4 spreadsheet formulas, M5 OTP echo in production, M6 demo accounts by default | **Fixed** |
| M1 forgot password | **Partly fixed** (Phase 1): by OTP to the mobile on the account. Accounts without a mobile still need an administrator; there is no email reset |
| M2 second factor | **Fixed** (Phase 1): optional for staff; compulsory for platform admins with `REQUIRE_PLATFORM_2FA=true` |
| M3 late online payment | **Fixed**: noted in the audit log and the fee staff are told. Refunds are still done in Razorpay |
| M7 public API docs | **Partly fixed**: off in production (`API_DOCS=true` shows them). Content Security Policy still off |
| M8 export and deletion | **Partly fixed**: a school can download all its data. Deletion is not built: it needs a retention rule from the owner |
| M9 old data | **Fixed**: daily removal of old codes, sessions and finished jobs |

### Check existing data

Payments already recorded through the test gateway took no money. Review them on any real database:

```sql
select school_id, receipt_no, amount_paise, paid_at from payments where gateway = 'mock' order by paid_at;
```

## Critical (fix before real schools or real money)

### C1. A parent can mark fees paid without paying — Proven
- The setting `payments.gateway` defaults to `mock` (`src/modules/settings/registry.ts`). New schools get that default.
- `POST /api/payments/mock/:orderId/complete` returns a valid signature to any signed-in user, in every environment.
- Probe with the server in production mode: a parent's invoice went from `due` to `paid` and a receipt number was issued. No money moved.
- **Fix:** refuse the mock gateway when `NODE_ENV=production` (both creating and completing orders), change the default to "online payment off until a gateway is set up", and review existing payments whose `gateway = 'mock'`.

### C2. One command can erase the live database — Code
- `backend/.env` points to a remote database. `npm run db:reset` in `backend/` runs `drop schema public cascade` on whatever `DATABASE_URL` names (`src/scripts/migrate.ts`).
- `npm run db:seed -- --force` also wipes tenant data. The browser tests refuse a remote database; these two scripts do not.
- **Fix:** refuse reset and forced seed for a non-local host unless an explicit override is given. Keep development and production env files separate.

### C3. All schools' fee payments use one Razorpay account — Code
- Razorpay keys are platform-wide (`src/modules/integrations/integrations.service.ts`). A school only chooses "Razorpay"; it cannot enter its own account.
- Parents' fees would therefore be collected into the platform owner's account, with no settlement, refund or reconciliation process for each school.
- **Fix:** decide the money model before going live: each school's own Razorpay account, or Razorpay Route (split settlement). Take legal and accounting advice; collecting money for others is regulated.

## High

### H1. Managing users is enough to become School Admin — Proven
- `POST /api/users` and `PUT /api/users/:id` let the caller assign any role, including to themselves.
- Probe: a custom role with only `users.read` and `users.write` changed itself to School Admin and held 31 permissions.
- Only School Admin has `users.write` by default, so this needs a custom role to exist.
- **Fix:** a caller may only grant permissions they already hold, and may not change their own role.

### H2. Records can point at another school's rows — Proven
- Row-level security filters reads and writes of a row, but **foreign key checks ignore it**. 62 foreign keys between tenant tables use `id` only.
- Probe: a school admin saved another school's `roleId` on their own staff member, and another school's teacher as a class teacher. Both returned 200 and were stored.
- A user holding another school's role gets that role's permission list. Data access stays limited to their own school.
- Exploiting it needs a UUID from the other school, which is hard to guess. It still breaks the isolation guarantee.
- **Fix:** check every client-supplied id inside the tenant transaction now; then add composite keys `(school_id, id)` and composite foreign keys so the database refuses it.

### H3. Sign-in limits can be bypassed — Proven in the app, depends on the proxy
- `trustProxy: true` makes the app believe any `X-Forwarded-For` header.
- Probe: 8 wrong passwords with the same header gave `429` after 5; with a new header each time, all 8 were tried.
- `deploy/nginx.conf` appends to the header sent by the client, so that setup is exposed. Caddy replaces untrusted values by default.
- There is no per-account lockout for passwords.
- **Fix:** trust only the known proxy address, and add a per-account failed-attempt limit.

### H4. Two workers can run the same job — Proven
- The claim query only increases `attempts`; the job stays `pending` and due (`src/jobs/worker.ts`).
- Probe: a second claim returned the same job while the first was unfinished. The code comment says several workers are safe.
- Effect with more than one worker: duplicate SMS and push messages.
- **Fix:** mark a job as taken (`locked_until`) when claiming it.

### H5. Plans and expiry are not enforced — Proven
- Probe: a school with a plan limit of 1 student and a paid period that ended 400 days ago admitted a new student (201).
- **Fix:** see [SUBSCRIPTION_BILLING_DESIGN.md](SUBSCRIPTION_BILLING_DESIGN.md).

## Medium

| # | Finding | Evidence | Suggested fix |
| --- | --- | --- | --- |
| M1 | No "forgot password". Staff with email sign-in depend on an admin reset. | Code | Email or OTP reset flow |
| M2 | No second factor, including for platform admins who can see every school. | Code | TOTP, required for platform admins |
| M3 | A webhook for an invoice already paid (for example at the counter) fails with an error. The money is captured but not recorded, and there is no refund flow. | Code | Record as "needs review", add refunds |
| M4 | CSV export writes cell values as they are. A name starting with `=` can run as a formula in Excel. | Code | Prefix risky cells with `'` |
| M5 | Production accepts `OTP_DEV_ECHO=true` and the default `MOCK_GATEWAY_SECRET`. | Code | Refuse to start |
| M6 | The login screen shows demo accounts unless the build sets `VITE_DEMO_MODE=false`. | Code | Default to off |
| M7 | API documentation at `/api/docs` is public. Content Security Policy is switched off. | Code | Protect docs, add a CSP |
| M8 | No way to export or delete a school's data. Student data is personal data of minors; the DPDP Act applies. | Code | Export and deletion with retention rules |
| M9 | Old OTP codes, refresh tokens and finished jobs are never removed. | Code | Daily clean-up job |

## What is already done well

- Row-level security is on for every table that carries `school_id`; the app's database role is not a superuser and cannot bypass it.
- All SQL values are bound parameters.
- Access tokens last 15 minutes and are kept in memory; the refresh token is an httpOnly cookie, rotated, with reuse detection.
- Each request reloads the user, so disabling a user or suspending a school takes effect at once.
- OTP codes and refresh tokens are stored as hashes; outside-service secrets are encrypted (AES-256-GCM).
- Payment signatures are verified on the server and `gateway_payment_id` is unique.
- The audit log cannot be updated or deleted by the app role.
- Parents are limited to their own children by an explicit check.
- AI features receive class-wise totals only.

## Not covered

Dependency vulnerability scan, server and network configuration of the real deployment, load testing, and a line-by-line review of every one of the 191 routes. 23 routes declare no permission on the route and should be reviewed one by one (see [RBAC_PERMISSION_MATRIX.md](RBAC_PERMISSION_MATRIX.md)).
