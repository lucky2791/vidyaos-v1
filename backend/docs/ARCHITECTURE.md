# VidyaOS architecture

## Overview

![request flow: PWA → Caddy/nginx → Fastify API → PostgreSQL; worker → outbox → Web Push/SMS](./architecture.svg)

- **One TypeScript monorepo** (two folders, `backend/` and `frontend/`, each with its own packages):
  - `backend` is a modular-monolith API.
  - `frontend/app` is one React PWA. It serves every role on every screen size.
- **PostgreSQL is the system of record and the job queue.** Background jobs live in an `outbox` table, so production needs no Redis.
- **Multi-tenant through row-level security (RLS).** Every request runs in a transaction that sets `app.school_id`. Postgres policies on every school table then hide other schools' rows. They also refuse writes to other schools' rows, even if application code has a bug.

## Request lifecycle

1. The browser sends `Authorization: Bearer <access JWT>`. The access token lives only in memory. A rotating, httpOnly **refresh cookie** (`/api/auth` path only) restores the session on reload.
2. `app.authenticate` verifies the JWT. It then loads the user, role and permissions **fresh from the DB** on every request, so role edits and disabled accounts take effect immediately.
3. A route `preHandler` checks permissions (`requirePerm('fees.collect')`). Parent endpoints additionally check guardian links.
4. `withTenant(req, tx => …)` opens a transaction as `vidya_app` and sets `app.school_id` and `app.user_id`. All SQL inside is filtered by RLS.
5. Errors always have the shape `{ error: { code, message, details? } }`. Validation errors include per-field messages, which the forms show inline. Postgres constraint violations become readable 409/400 responses.

## Database access

- `db.tenant` / `db.system` open the transaction and set the school for row-level security. Queries run inside it with `orm(tx)` (`core/orm.ts`).
- A few reports that join many tables (day book, ageing, GST receipts, dashboard totals) are still SQL, run with `report(tx, sql\`...\`)`.
- Table definitions are in `db/schema.ts`. After adding a migration, run `npm run db:schema` against a migrated local database; a test fails if they differ.
- Inside a single-table select, Drizzle writes columns without the table name. For a correlated subquery, build it with the query builder and place it in `sql\`\${subquery}\``.
- A `sql\`\`` piece spreads a bare array into several values: pass `sql.param(list)`, or use `inArray`.

## Module layout (API)

Every module follows the same shape, so knowing one module means knowing all of them.

| File | Responsibility |
| --- | --- |
| `*.routes.ts` | HTTP: zod schemas (validation + OpenAPI), permissions, audit entries |
| `*.service.ts` | Use cases and queries (Drizzle ORM, always parameterised) |
| `*.domain.ts` | Pure business rules with no I/O, unit-tested. Examples: late fee, invoice status, edit window, attendance %, rupees in words. |

Modules: auth, schools (platform), settings, users and roles, academics, students, attendance, fees (+ payments, gateways, receipt), comms (circulars, notifications, push), dashboard, reports, audit, parent.

## Settings-driven behaviour

`modules/settings/registry.ts` is the **single list** of school-level settings. Each entry has a zod type, a default, a group, a label, help text and an input kind.

- Business code reads settings with `getSettings(tx, schoolId, [...keys])`. Nothing is hardcoded.
- `PUT /api/settings` validates against the registry.
- The web **Settings screen is generated from the registry**. Adding a setting is a one-file change.

Deployment-level configuration (secrets, URLs, limits) is in env (`src/config.ts`). It is validated at start-up, and empty values count as "not set".

## Offline & sync (PWA)

| Layer | What it does |
| --- | --- |
| Service worker (`src/sw.ts`) | Precaches the app shell, every screen chunk, fonts and icons. SPA navigation works offline. |
| React Query cache → IndexedDB | Every screen opened once renders offline with its last data. The cache is per user and cleared on logout. |
| Outbox (`lib/outbox.ts`) | Writes that must not be lost (attendance) are queued in IndexedDB when offline. Each op carries an `opId`, which the server uses to drop duplicates. |
| Replay | (a) The app replays on `online`/focus, and (b) **Background Sync**: the service worker refreshes the session from the cookie and replays queued ops even when the app is closed (Chrome/Android). |
| Rosters | Teachers' rosters for today are prefetched when the dashboard opens, so marking works even if the phone goes offline before opening the screen. |
| Updates | New versions wait. The app shows "Update now" and never reloads mid-task. |

## Notifications

Domain events write an `outbox` row in the **same transaction** as the change; a worker job runs it later. Examples:

- `attendance.absent`
- `circular.published`
- `payment.received`

The worker claims jobs with `FOR UPDATE SKIP LOCKED`, so several workers are safe. Failed jobs retry with exponential backoff, up to 5 attempts.

Each job does two things:

- creates in-app `notifications`;
- sends Web Push (VAPID) to every device subscription of the user. Subscriptions that return 404/410 are cleaned up.

A daily job per school marks invoices overdue, adds the late fee once, and sends fee reminders N days before the due date. The fee job is idempotent per day, and the reminders are idempotent per invoice.

## Payments

`fees/gateways.ts` defines a `Gateway` interface with two adapters: **Razorpay** and a **test gateway**. Both use Razorpay's signature contract (`HMAC_SHA256(order_id|payment_id)`), so the client and server flows are identical.

How a payment is recorded:

- `recordPayment` locks the invoice row, rejects overpayment and issues a **gap-free receipt number** from a per-school counter.
- The gateway payment id is unique, so verify, webhook and retry can never double-record a payment.

## Security summary

- **Row-level security** on all school tables. The app role has no BYPASSRLS. The audit log has UPDATE and DELETE revoked.
- **Passwords:** bcrypt.
- **OTPs:** stored as SHA-256 hashes, 5-minute TTL, 3 requests per 10 minutes, lockout after 5 wrong attempts. Unknown numbers are not revealed.
- **Refresh tokens:** stored hashed and rotated on every refresh. Reusing an old token ends all of that user's sessions.
- **Headers and limits:** Helmet headers, per-IP rate limits, strict CORS. Logs redact Authorization and Cookie headers.
- **Audit log:** every write records who, what, when and from which IP.

## Decisions (ADR summary)

| # | Decision | Why |
| --- | --- | --- |
| 001 | TypeScript everywhere | One language for API, PWA and tests; simple tooling |
| 002 | **Fastify** + zod (`fastify-type-provider-zod`) instead of NestJS | Same modular-monolith shape with far less framework code. Schemas give validation, types and OpenAPI from one source. |
| 003 | **Drizzle ORM** on the **postgres.js** driver (replaced hand-written SQL on 30 Nov 2026) | Typed queries and column names checked at build time. Migrations stay plain SQL, which carries row-level security and the same-school foreign keys |
| 004 | **Postgres outbox** instead of Redis/BullMQ | One less moving part for school-scale load. Jobs commit atomically with the change that caused them. Redis can be added later without changing call sites (`enqueue`). |
| 005 | RLS for tenancy | Isolation is enforced by the database, not by remembering `where school_id = …` |
| 006 | One role-based PWA, separate desktop and mobile shells | One codebase. Desktop gets tables and a sidebar; phones get bottom tabs, cards and sheets. It can be wrapped later with Capacitor for the Play Store and App Store. |
| 007 | Money in paise (`bigint`), dates as `YYYY-MM-DD` in the school time zone | No float rounding and no time-zone drift |

Decisions 002–004 differ from the earlier rebuild plan (NestJS, Kysely, Redis). Each choice keeps the same boundaries and can be swapped module by module if scale requires it.
