# VidyaOS API reference

- **Interactive docs:** Swagger UI at `/api/docs` on any running server.
- **Machine-readable spec:** [`openapi.json`](./openapi.json) (OpenAPI 3). Regenerate it with `npm run openapi` in `backend/`.

## Conventions

- **Auth:** call `POST /api/auth/login` or `POST /api/auth/otp/verify` to get `accessToken` (valid 15 minutes). Send it as `Authorization: Bearer <token>`. `POST /api/auth/refresh` uses the httpOnly `vos_rt` cookie and returns a new token.
- **Errors:** every error has the shape `{ "error": { "code", "message", "details"? } }`. Validation errors carry `details.fields`, keyed by field name.
- **Money:** always in **paise** (₹1 = 100).
- **Dates:** `YYYY-MM-DD`, in the school's time zone (setting `school.timezone`).
- **Lists:** take `page` and `pageSize`, and return `{ items, total, page, pageSize }`.
- **CSV exports:** every export endpoint has `export.csv` in its path or accepts `format=csv`.
- **Access control:** every endpoint checks permissions (see `GET /api/roles/permissions`), and the database enforces school isolation.

## Auth

| Method | Path | Summary |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Sign in with email/phone and password |
| `POST` | `/api/auth/otp/request` | Send a login OTP to a mobile number |
| `POST` | `/api/auth/otp/verify` | Verify OTP and sign in |
| `POST` | `/api/auth/refresh` | Get a new access token (uses the httpOnly refresh cookie) |
| `POST` | `/api/auth/logout` | Sign out this device |
| `GET` | `/api/auth/me` | Current user, role, permissions, school, children (parents), sections (teachers) |
| `POST` | `/api/auth/password` | Change own password (signs out other devices) |

## Schools (platform)

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/platform/schools` | List all schools with usage |
| `POST` | `/api/platform/schools` | Onboard a new school (creates roles, academic year and admin account) |
| `PATCH` | `/api/platform/schools/{id}` | Suspend / reactivate a school or change plan |

## School

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/school` | Own school profile |
| `PUT` | `/api/school` | Update own school profile |

## Settings

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/settings` | All settings with definitions, current values and defaults |
| `PUT` | `/api/settings` | Save one or more settings (validated against the registry) |
| `DELETE` | `/api/settings/{key}` | Reset a setting to its default |

## Users

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/users` | List staff (not parents) with search and filters |
| `POST` | `/api/users` | Add a staff member. Returns a one-time temporary password if none given. |
| `PUT` | `/api/users/{id}` | Update a staff member |
| `POST` | `/api/users/{id}/reset-password` | Generate a new temporary password and sign the user out everywhere |

## Roles

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/roles` | Roles with member counts |
| `POST` | `/api/roles` | Create a custom role |
| `GET` | `/api/roles/permissions` | Permission catalogue |
| `PUT` | `/api/roles/{id}` | Edit role name and permissions |
| `DELETE` | `/api/roles/{id}` | Delete a custom role with no members |

## Academics

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/academic-years` | Academic years |
| `POST` | `/api/academic-years` | Add an academic year |
| `POST` | `/api/academic-years/{id}/make-current` | Make this the current year |
| `GET` | `/api/classes` | Classes with their sections, class teacher and student counts |
| `POST` | `/api/classes` | Add a class, optionally with sections |
| `PUT` | `/api/classes/{id}` | Rename a class |
| `DELETE` | `/api/classes/{id}` | Delete an empty class |
| `POST` | `/api/classes/{id}/sections` | Add a section |
| `PUT` | `/api/sections/{id}` | Edit a section / assign class teacher |
| `DELETE` | `/api/sections/{id}` | Delete an empty section |
| `GET` | `/api/holidays` | Holidays (optionally in a date range) |
| `POST` | `/api/holidays` | Add a holiday |
| `DELETE` | `/api/holidays/{id}` | Remove a holiday |

## Students

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/students` | Search and filter students (paged) |
| `POST` | `/api/students` | Admit a student (guardians get a parent login by phone) |
| `GET` | `/api/students/export.csv` | Export filtered students as CSV |
| `GET` | `/api/students/import/template.csv` | CSV template for bulk import |
| `POST` | `/api/students/import` | Bulk import students from CSV. Validates every row; imports only when there are no errors (unless dryRun). |
| `GET` | `/api/students/{id}` | Student profile with guardians, attendance and fees |
| `PUT` | `/api/students/{id}` | Update a student |
| `POST` | `/api/students/{id}/guardians` | Add or update a guardian |
| `DELETE` | `/api/students/{id}/guardians/{guardianId}` | Unlink a guardian |

## Attendance

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/attendance/sections` | Sections with marking status for a date (own sections for teachers) |
| `GET` | `/api/attendance/roster` | Students of a section with their status on a date |
| `PUT` | `/api/attendance` | Save attendance for a section and date. Idempotent per opId (safe to retry from offline queue). |
| `GET` | `/api/attendance/trend` | Daily attendance % for a period (whole school, class or section) |
| `GET` | `/api/attendance/students/{id}` | Calendar of one student for a month |

## Fees

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/fees/heads` | Fee heads |
| `POST` | `/api/fees/heads` | Add a fee head |
| `PUT` | `/api/fees/heads/{id}` | Edit a fee head |
| `GET` | `/api/fees/structure` | Fee structure matrix for the current academic year |
| `PUT` | `/api/fees/structure` | Save fee structure amounts (0 removes an entry) |
| `GET` | `/api/fees/invoices` | Invoices with filters (paged); "open" = due, partial or overdue |
| `GET` | `/api/fees/periods` | Distinct billing periods (for filters) |
| `GET` | `/api/fees/invoices/{id}` | Invoice with lines and payments (parents: own children only) |
| `POST` | `/api/fees/invoices/generate` | Generate invoices for a billing period from the fee structure |
| `POST` | `/api/fees/invoices/{id}/discount` | Apply a discount / concession |
| `POST` | `/api/fees/invoices/{id}/cancel` | Cancel an unpaid invoice |
| `POST` | `/api/fees/invoices/{id}/payments` | Record an offline payment at the counter (cash, cheque, UPI, transfer) |
| `POST` | `/api/fees/run-overdue` | Apply overdue status and late fees now (also runs daily) |
| `GET` | `/api/fees/payments` | Payments (paged) |
| `GET` | `/api/fees/payments/export.csv` | Export payments as CSV |
| `GET` | `/api/fees/invoices/{id}/invoice.pdf` | Invoice PDF (parents: own children only) |
| `GET` | `/api/fees/payments/{id}/receipt.pdf` | Receipt PDF (parents: own children only) |

## Payments (online)

| Method | Path | Summary |
| --- | --- | --- |
| `POST` | `/api/payments/orders` | Create a checkout order for an invoice (parent of the student, or fees.collect) |
| `POST` | `/api/payments/mock/{orderId}/complete` | Test gateway: complete or fail a checkout (demo only) |
| `POST` | `/api/payments/verify` | Verify the checkout signature and record the payment (idempotent) |
| `POST` | `/api/payments/webhook/razorpay` | Razorpay webhook (payment.captured) |

## Circulars

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/circulars` | Circulars visible to me, newest first |
| `POST` | `/api/circulars` | Publish a circular (notifies the audience by push and in-app) |
| `GET` | `/api/circulars/{id}` | Open a circular (marks it read) |
| `DELETE` | `/api/circulars/{id}` | Withdraw a circular |
| `POST` | `/api/circulars/{id}/read` | Mark read (used by offline sync) |

## Notifications

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/notifications` | My in-app notifications |
| `POST` | `/api/notifications/{id}/read` | Mark one read |
| `POST` | `/api/notifications/read-all` | Mark all read |

## Push

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/push/vapid-key` | Public VAPID key for PushManager.subscribe |
| `POST` | `/api/push/subscribe` | Save this device's push subscription |
| `POST` | `/api/push/unsubscribe` | Remove this device's push subscription |
| `POST` | `/api/push/test` | Send a test notification to my devices |

## Parent app

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/parent/home` | Home: each child's today status, attendance %, dues; latest circulars |
| `GET` | `/api/parent/children/{id}/attendance` | Month calendar for my child |
| `GET` | `/api/parent/children/{id}/invoices` | Invoices of my child |
| `GET` | `/api/parent/payments` | Payment history for all my children |
| `GET` | `/api/parent/children/{id}/timetable` | Weekly timetable of my child |
| `GET` | `/api/parent/children/{id}/homework` | Recent homework of my child |
| `GET` | `/api/parent/children/{id}/leaves` | Leave requests of my child |
| `POST` | `/api/parent/children/{id}/leaves` | Ask for leave for my child |
| `POST` | `/api/parent/leaves/{id}/cancel` | Cancel my pending leave request |
| `GET` | `/api/parent/children/{id}/results` | Published exam results of my child |
| `GET` | `/api/parent/children/{id}/results/{examId}/report-card.pdf` | Report card of my child |
| `GET` | `/api/parent/children/{id}/messages` | Chat with the class teacher of my child |
| `POST` | `/api/parent/children/{id}/messages` | Write to the class teacher |
| `GET` | `/api/parent/children/{id}/pickup-passes` | Pickup passes of my child from today |
| `POST` | `/api/parent/children/{id}/pickup-passes` | Make a pickup pass |
| `POST` | `/api/parent/pickup-passes/{id}/cancel` | Cancel an unused pickup pass |
| `GET` | `/api/parent/children/{id}/bus` | Bus route of my child and the running trip |

## Dashboard

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/dashboard` | Role-aware dashboard: school KPIs, fee and attendance trends, teacher worklist |
| `GET` | `/api/approvals` | Work waiting for the owner or principal |

## Reports

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/reports/attendance` | Attendance by student for a period (flags students below the threshold) |
| `GET` | `/api/reports/collection` | Fee collection by day, method and class |
| `GET` | `/api/reports/defaulters` | Students with overdue or unpaid fees, with guardian contact |

## Audit

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/audit` | Immutable audit log of every change in this school |

## Timetable

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/timetable/periods` | School periods (bell timings) |
| `PUT` | `/api/timetable/periods` | Replace the period list. Removing a period also removes its classes. |
| `GET` | `/api/timetable/sections/{id}` | Weekly timetable of a section |
| `GET` | `/api/timetable/mine` | My own teaching week |
| `GET` | `/api/timetable/teachers` | Staff who can be given a period |
| `PUT` | `/api/timetable/sections/{id}/slots` | Set or clear one slot (empty subject clears it) |

## Homework

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/homework/sections` | Sections I can give homework to |
| `GET` | `/api/homework` | Homework, newest first |
| `POST` | `/api/homework` | Give homework (notifies parents of the section) |
| `DELETE` | `/api/homework/{id}` | Remove homework (author or timetable manager) |

## Leave

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/leaves` | Leave requests I can decide, pending first |
| `POST` | `/api/leaves/{id}/decide` | Approve or reject a pending request (notifies the parent) |

## Exams

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/grading` | Grading table of the school |
| `PUT` | `/api/grading` | Choose CBSE grades, a custom table, or marks only |
| `GET` | `/api/exams` | Exams of the current academic year |
| `POST` | `/api/exams` | Create an exam |
| `DELETE` | `/api/exams/{id}` | Delete a draft exam with no marks |
| `GET` | `/api/exams/{id}` | Subjects of an exam, with marking progress per section |
| `PUT` | `/api/exams/{id}/papers` | Add subjects (or change max marks) for one or more classes |
| `DELETE` | `/api/exams/papers/{id}` | Remove a subject that has no marks |
| `GET` | `/api/exams/papers/{id}/marks` | Mark sheet of one subject for one section |
| `PUT` | `/api/exams/papers/{id}/marks` | Save marks. A blank entry (no marks, not absent) clears the student. |
| `GET` | `/api/exams/{id}/report-cards.pdf` | Report cards of one section (exam managers or the class teacher) |
| `POST` | `/api/exams/{id}/publish` | Publish results to parents |
| `POST` | `/api/exams/{id}/unpublish` | Hide results again to correct marks |

## Messages

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/messages/threads` | Conversations I can see; with q, search students to start one |
| `GET` | `/api/messages/students/{id}` | One conversation (marks it read) |
| `POST` | `/api/messages/students/{id}` | Write to the parents of a student |

## Staff HR

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/hr/me` | My leave requests and my attendance this month |
| `POST` | `/api/hr/leaves` | Ask for my own leave |
| `GET` | `/api/hr/leaves` | Staff leave requests, pending first |
| `POST` | `/api/hr/leaves/{id}/cancel` | Cancel my pending request |
| `POST` | `/api/hr/leaves/{id}/decide` | Approve or reject a colleague's request |
| `GET` | `/api/hr/attendance` | All staff with their status on a date |
| `PUT` | `/api/hr/attendance` | Save staff attendance for a date |

## Pickup

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/pickup/today` | Passes valid today |
| `GET` | `/api/pickup/lookup` | Find today's pass by its 6-digit code |
| `POST` | `/api/pickup/{id}/confirm` | Record that the child was handed over (once) |

## Integrations (platform)

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/platform/integrations` | Keys of outside services (secrets are masked) |
| `PUT` | `/api/platform/integrations` | Save keys. A string saves it, null removes the saved value, a missing key is left alone. |
| `POST` | `/api/platform/integrations/push/generate` | Create new push keys (devices must turn notifications on again) |
| `POST` | `/api/platform/integrations/test` | Check a saved key by calling the service |

## AI

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/ai/status` | Is AI set up, and how many requests are left this month |
| `POST` | `/api/ai/circular-draft` | Draft a circular (a person must check it before publishing) |
| `POST` | `/api/ai/ask` | Ask Vidya about the school (only class-wise totals are sent to the AI) |

## Transport

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/transport/routes` | Bus routes with riders count and any running trip |
| `POST` | `/api/transport/routes` | Add a bus route |
| `GET` | `/api/transport/drivers` | Staff who can be given a route |
| `PUT` | `/api/transport/routes/{id}` | Edit a bus route |
| `DELETE` | `/api/transport/routes/{id}` | Delete a bus route (its riders are removed) |
| `GET` | `/api/transport/routes/{id}` | Stops and riders of a route |
| `PUT` | `/api/transport/routes/{id}/stops` | Save the stops of a route, in order |
| `PUT` | `/api/transport/riders/{id}` | Put a student on a route (moves them if they were on another) |
| `DELETE` | `/api/transport/riders/{id}` | Take a student off the bus |
| `GET` | `/api/driver/today` | My routes, and the trip I am running |
| `POST` | `/api/driver/trips` | Start a trip on my route |
| `POST` | `/api/driver/trips/{id}/location` | Send the bus position of my running trip |
| `PUT` | `/api/driver/trips/{id}/riders/{studentId}` | Mark a rider as on board, got off, or not coming (null clears) |
| `POST` | `/api/driver/trips/{id}/end` | End my trip (its location is removed) |

## System health (platform)

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/api/platform/health` | Server, background jobs, recent errors and last backup |
| `POST` | `/api/platform/health/retry-jobs` | Try failed background jobs again (login codes are not resent) |
