# System architecture: current and proposed

## Current

```
Browser / installed app ──► public address
   ├─ website pages ─────► Next.js website (frontend/website)
   ├─ app pages ─────────► React PWA, static files (frontend/app)
   └─ /api ──────────────► Fastify API (backend) ──► PostgreSQL (row-level security)
                               │                          ▲
                               └─ outbox table ──► worker ┘ ──► SMS, push
API ──► Razorpay, Anthropic
```

- A **modular monolith**: one API, one database, one worker (in the API process or separate).
- Request path: rate limit → token check → user, role and school status reloaded → validation → permission → transaction that sets the school for row security → SQL.
- Background work is a table (`outbox`), retried up to 5 times with backoff. A fee job runs per school once a day.
- Errors have one shape: `{ error: { code, message, details } }`.
- Process memory holds the rate limits, a 30-second dashboard cache and the recent error list.

### Strengths
Small, readable, typed end to end, few moving parts, tenant isolation enforced in the database, 114 API tests and browser tests.

### Weaknesses
- Most business logic and SQL sit in route files (for example exams, transport, fees routes). Only some modules have a service layer.
- Platform concerns (identity, tenancy, plans) and school concerns share one `modules/` folder.
- Modules import each other's route files (the parent module imports from eight of them).
- No entitlement layer, so plan rules have nowhere to live.
- Responses use `any` in many places; there are no response schemas for most routes.

## Proposed

Stay a modular monolith. Nothing measured justifies microservices.

```
backend/src/
├─ core/          database, errors, validation, queue, logging (no business rules)
├─ platform/      identity, tenancy, entitlements, billing, notifications, audit, integrations, console
└─ school/        students, academics, attendance, fees, exams, ... (product modules)
```

Rules:

1. `school/` may use `platform/` and `core/`; never the other way.
2. A module exposes a service file; other modules import only that, never route files.
3. Routes validate and call services; services hold rules and SQL.
4. One entitlement check (`requireFeature`, `requireCapacity`) beside `requirePerm`.
5. One id-ownership helper for every id received from a client.
6. New API changes that break clients go under `/api/v1`; today's paths stay.

| Decision | Chosen | Trade-off |
| --- | --- | --- |
| Monolith | Keep | One deploy unit; scale the whole API together |
| Database per tenant | No, shared with row security | Cheapest to run; isolation depends on policies and composite keys |
| Queue | Keep PostgreSQL outbox, fix claiming | No new service; add Redis only if measured load needs it |
| Cache | In memory today; shared cache only with several API servers | Simplicity now |
| ORM | None, keep SQL | Full control; types must be written by hand |

The move is done one module at a time, with tests passing after each step. It is the **last** phase of the roadmap, after the security and billing work.

## Roadmap

| Phase | Goal | Contents | Done when | Size |
| --- | --- | --- | --- | --- |
| 0 (done 30 Nov 2026) | Stop the serious risks | C1, C2, H1, H3, H4, M4, M5, M6; id checks for H2 | Each probe in the audit fails to reproduce and has a test | Small |
| 1 (done 30 Nov 2026) | Isolation and sign-in | Composite foreign keys with a data check first, password reset, MFA for platform admins | Database refuses cross-school references | Medium |
| 2 (mostly done 30 Nov 2026) | Money | Fee money model (C3), subscription lifecycle, entitlements, GST invoices, refunds | A trial can start, expire, renew and be limited, with tests | Large |
| 3 | Operations | CI, monitoring and alerts, restore drill, clean-up jobs, data export and deletion | A failed deploy or job raises an alert | Medium |
| 4 | Structure and scale | platform/school split, services, load test, batch invoicing | Measured load target met | Medium to large |

## Decisions needed from the owner

1. Fee money: each school's own Razorpay account, or Razorpay Route?
2. When a plan expires: how many days of grace, then read-only or blocked?
3. Which features and limits belong to each plan?
4. Company GST details for subscription invoices.
5. Where production runs, and whether the current remote database holds real school data.
