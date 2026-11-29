# API

- Full specification: [`../openapi.json`](../openapi.json), regenerated with `npm run openapi` in `backend/`. A running server also shows it at `/api/docs`.
- Hand-written notes: [`../API.md`](../API.md).
- The route and guard list: [RBAC_PERMISSION_MATRIX.md](RBAC_PERMISSION_MATRIX.md).

## Conventions

| Topic | Rule today |
| --- | --- |
| Base path | `/api`, no version |
| Sign-in | `Authorization: Bearer <access token>`; refresh by httpOnly cookie on `/api/auth` |
| Money, dates | Paise; `YYYY-MM-DD` in the school's time zone |
| Errors | `{ error: { code, message, details? } }` |
| Lists | Many return `{ items, total, page, pageSize }`; others return an array |
| Limits | Per IP per minute: sign-in 10, other calls 600 (defaults) |

## To standardise

One list shape, response schemas for every route (so the specification describes results and nothing extra is returned), `/api/v1` for breaking changes, and idempotency keys for payment-creating calls.

## Routes by module

| Module | Routes |
| --- | ---: |
| academics | 13 |
| ai | 3 |
| attendance | 5 |
| audit | 1 |
| auth | 7 |
| comms | 12 |
| dashboard | 2 |
| exams | 13 |
| fees | 21 |
| homework | 4 |
| hr | 7 |
| integrations | 4 |
| leave | 2 |
| messages | 3 |
| parent | 17 |
| pickup | 3 |
| platform | 20 |
| public | 5 |
| reports | 3 |
| schools | 5 |
| settings | 3 |
| students | 9 |
| timetable | 6 |
| transport | 14 |
| users | 9 |
| **Total** | **191** |
