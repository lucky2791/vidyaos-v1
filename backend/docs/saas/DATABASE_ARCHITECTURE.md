# Database

PostgreSQL. Plain SQL migrations in `backend/migrations`, applied in order by `src/scripts/migrate.ts`; `900_grants.sql` runs every time. Money is stored in paise.

## Conventions

- `uuid` ids, `school_id` on tenant tables, row security by policy.
- Gap-free invoice and receipt numbers from `counters`.
- Uniqueness protects against double work: one invoice per student per period, one payment per gateway payment id.

## Observations

| Topic | State | Recommendation |
| --- | --- | --- |
| Tenant integrity | Foreign keys on `id` only | Composite `(school_id, id)` keys. First run a query for existing mismatches. |
| Migrations | Forward only, no lock | Take an advisory lock so two servers starting together do not collide; write expand-then-contract changes |
| Remote database | Does not yet have migrations 014 and 015 (plans and signup) | Back up and migrate before running current code against it |
| Growth tables | `attendance`, `audit_log`, `notifications`, `outbox` grow without limit | Retention rules; partition only when measured |
| Subscription data | `schools.plan` and `paid_until` only | Separate subscription, invoice and event tables |
| Backups | Local script at start and daily; `deploy/backup.sh` for servers | Off-site copies and a monthly restore drill on the real server |
| Query performance | Not measured | Load test with realistic data before adding indexes |

## Tables

Generated from the migrated local database.

| Table | Columns | Belongs to a school | Row security | Refers to |
| --- | ---: | :-: | :-: | --- |
| `academic_years` | 6 | ✔ | ✔ |  |
| `ai_usage` | 3 | ✔ | ✔ |  |
| `attendance` | 10 | ✔ | ✔ | sections, students, users |
| `audit_log` | 9 | ✔ | ✔ | users |
| `bus_boardings` | 5 | ✔ | ✔ | bus_trips, students |
| `bus_riders` | 4 | ✔ | ✔ | bus_routes, bus_stops, students |
| `bus_routes` | 6 | ✔ | ✔ | users |
| `bus_stops` | 5 | ✔ | ✔ | bus_routes |
| `bus_trips` | 12 | ✔ | ✔ | bus_routes, users |
| `circular_reads` | 4 | ✔ | ✔ | circulars, users |
| `circulars` | 10 | ✔ | ✔ | users |
| `classes` | 5 | ✔ | ✔ |  |
| `counters` | 3 | ✔ | ✔ |  |
| `exam_marks` | 7 | ✔ | ✔ | exam_papers, students, users |
| `exam_papers` | 6 | ✔ | ✔ | classes, exams |
| `exams` | 8 | ✔ | ✔ | academic_years |
| `fee_heads` | 6 | ✔ | ✔ |  |
| `fee_structures` | 6 | ✔ | ✔ | academic_years, classes, fee_heads |
| `grading_schemes` | 5 | ✔ | ✔ |  |
| `guardians` | 6 | ✔ | ✔ | students, users |
| `holidays` | 4 | ✔ | ✔ |  |
| `homework` | 9 | ✔ | ✔ | sections, users |
| `invoice_lines` | 6 | ✔ | ✔ | fee_heads, invoices |
| `invoices` | 14 | ✔ | ✔ | students |
| `leave_requests` | 12 | ✔ | ✔ | students, users |
| `message_reads` | 4 | ✔ | ✔ | students, users |
| `messages` | 7 | ✔ | ✔ | students, users |
| `notifications` | 9 | ✔ | ✔ | users |
| `otp_codes` | 7 |  | **no** |  |
| `outbox` | 10 | ✔ | ✔ |  |
| `payment_orders` | 9 | ✔ | ✔ | invoices, users |
| `payments` | 12 | ✔ | ✔ | invoices, students, users |
| `pickup_passes` | 13 | ✔ | ✔ | students, users |
| `plans` | 14 |  | ✔ |  |
| `platform_settings` | 4 |  | ✔ | users |
| `push_subscriptions` | 8 | ✔ | ✔ | users |
| `refresh_tokens` | 8 |  | **no** | users |
| `roles` | 8 | ✔ | ✔ |  |
| `schema_migrations` | 2 |  | **no** |  |
| `schools` | 15 |  | ✔ | plans |
| `sections` | 7 | ✔ | ✔ | classes, users |
| `settings` | 5 | ✔ | ✔ | users |
| `signup_orders` | 21 | ✔ | ✔ | plans |
| `staff_attendance` | 6 | ✔ | ✔ | users |
| `staff_leaves` | 12 | ✔ | ✔ | users |
| `students` | 16 | ✔ | ✔ | classes, sections |
| `timetable_entries` | 7 | ✔ | ✔ | sections, timetable_periods, users |
| `timetable_periods` | 7 | ✔ | ✔ |  |
| `users` | 13 | ✔ | ✔ | roles |
