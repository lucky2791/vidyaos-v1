# Roles and permissions

- Permissions are defined in `src/core/permissions.ts`. Each school gets its own copy of the system roles and can add custom roles.
- Enforcement is on the server: `requirePerm`, `requirePlatform`, a parent guard, or a check inside the handler. The app hiding a button is not the control.
- **Platform admin** is a flag on the user, not a school role.
- **Known weakness:** whoever can manage users can grant any role (finding H1 in [SECURITY_AUDIT.md](SECURITY_AUDIT.md)).

Rules to add: a user may grant only permissions they hold; nobody changes their own role; every route declares its guard; a test fails when a new route has none.

## System roles (default; schools can edit them, except Parent)

| Permission | What it allows | School Admin | Principal | Accountant | Teacher | Driver | Parent |
| --- | --- | :-: | :-: | :-: | :-: | :-: | :-: |
| `dashboard.read` | View dashboard | ✔ | ✔ | ✔ | ✔ |  |  |
| `settings.read` | View settings | ✔ | ✔ |  |  |  |  |
| `settings.write` | Change settings | ✔ |  |  |  |  |  |
| `users.read` | View staff and users | ✔ | ✔ |  |  |  |  |
| `users.write` | Add and edit staff and users | ✔ |  |  |  |  |  |
| `roles.write` | Create and edit roles | ✔ |  |  |  |  |  |
| `academics.read` | View classes and sections | ✔ | ✔ | ✔ | ✔ |  |  |
| `academics.write` | Manage classes, sections and holidays | ✔ |  |  |  |  |  |
| `students.read` | View students | ✔ | ✔ | ✔ | ✔ |  |  |
| `students.write` | Add, edit and import students | ✔ |  |  |  |  |  |
| `students.export` | Export student data | ✔ | ✔ | ✔ |  |  |  |
| `attendance.read` | View attendance | ✔ | ✔ |  | ✔ |  |  |
| `attendance.mark` | Mark attendance for own sections | ✔ | ✔ |  | ✔ |  |  |
| `attendance.mark_any` | Mark or edit attendance for any section, any day | ✔ | ✔ |  |  |  |  |
| `fees.read` | View fees, invoices and payments | ✔ | ✔ | ✔ |  |  |  |
| `fees.write` | Manage fee heads, structures and invoices | ✔ |  | ✔ |  |  |  |
| `fees.collect` | Record offline payments (cash, cheque, transfer) | ✔ |  | ✔ |  |  |  |
| `timetable.manage` | Edit school periods and timetables | ✔ | ✔ |  |  |  |  |
| `homework.write` | Give homework | ✔ | ✔ |  | ✔ |  |  |
| `leave.decide` | Approve or reject student leave | ✔ | ✔ |  | ✔ |  |  |
| `exams.manage` | Create exams, set grading and publish results | ✔ | ✔ |  |  |  |  |
| `marks.enter` | Enter exam marks | ✔ | ✔ |  | ✔ |  |  |
| `messages.use` | Exchange messages with parents | ✔ | ✔ |  | ✔ |  |  |
| `pickup.verify` | Check pickup passes and hand over children | ✔ | ✔ |  | ✔ |  |  |
| `hr.manage` | Mark staff attendance and approve staff leave | ✔ | ✔ |  |  |  |  |
| `transport.manage` | Manage bus routes and riders, see running buses | ✔ | ✔ |  |  |  |  |
| `transport.drive` | Run bus trips and mark who got on and off | ✔ |  |  |  | ✔ |  |
| `circulars.read` | Read circulars | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `circulars.write` | Publish circulars | ✔ | ✔ |  |  |  |  |
| `reports.read` | View and export reports | ✔ | ✔ | ✔ |  |  |  |
| `audit.read` | View audit log | ✔ | ✔ |  |  |  |  |

Parents are also limited to their own children by a separate check.

## Guard of every route

Generated from the route files by pattern matching. "Signed in; checked inside the handler" means the permission is not declared on the route and needs a manual review. It does not mean the route is open.

| Method | Path | Guard |
| --- | --- | --- |
| GET | `/api/academic-years` | `academics.read` |
| POST | `/api/academic-years` | `academics.write` |
| POST | `/api/academic-years/:id/make-current` | `academics.write` |
| GET | `/api/classes` | `academics.read`, `students.read`, `attendance.read`, `fees.read` |
| POST | `/api/classes` | `academics.write` |
| PUT | `/api/classes/:id` | `academics.write` |
| DELETE | `/api/classes/:id` | `academics.write` |
| POST | `/api/classes/:id/sections` | `academics.write` |
| PUT | `/api/sections/:id` | `academics.write` |
| DELETE | `/api/sections/:id` | `academics.write` |
| GET | `/api/holidays` | signed in; checked inside the handler |
| POST | `/api/holidays` | `academics.write` |
| DELETE | `/api/holidays/:id` | `academics.write` |
| GET | `/api/ai/status` | `circulars.write`, `reports.read` |
| POST | `/api/ai/circular-draft` | `circulars.write` |
| POST | `/api/ai/ask` | `reports.read` |
| GET | `/api/attendance/sections` | `attendance.read` |
| GET | `/api/attendance/roster` | `attendance.read` |
| PUT | `/api/attendance` | `attendance.mark`, `attendance.mark_any` |
| GET | `/api/attendance/trend` | `attendance.read` |
| GET | `/api/attendance/students/:id` | `attendance.read` |
| GET | `/api/audit` | `audit.read` |
| POST | `/api/auth/login` | public (no sign-in) |
| POST | `/api/auth/otp/request` | public (no sign-in) |
| POST | `/api/auth/otp/verify` | public (no sign-in) |
| POST | `/api/auth/refresh` | public (no sign-in) |
| POST | `/api/auth/logout` | public (no sign-in) |
| GET | `/api/auth/me` | signed in; checked inside the handler |
| POST | `/api/auth/password` | signed in; checked inside the handler |
| GET | `/api/circulars` | `circulars.read` |
| GET | `/api/circulars/:id` | `circulars.read` |
| POST | `/api/circulars/:id/read` | `circulars.read` |
| POST | `/api/circulars` | `circulars.write` |
| DELETE | `/api/circulars/:id` | `circulars.write` |
| GET | `/api/notifications` | signed in; checked inside the handler |
| POST | `/api/notifications/:id/read` | signed in; checked inside the handler |
| POST | `/api/notifications/read-all` | signed in; checked inside the handler |
| GET | `/api/push/vapid-key` | signed in; checked inside the handler |
| POST | `/api/push/subscribe` | signed in; checked inside the handler |
| POST | `/api/push/unsubscribe` | signed in; checked inside the handler |
| POST | `/api/push/test` | signed in; checked inside the handler |
| GET | `/api/approvals` | `hr.manage` |
| GET | `/api/dashboard` | `dashboard.read` |
| GET | `/api/grading` | `marks.enter`, `exams.manage` (staff only) |
| PUT | `/api/grading` | `exams.manage` (staff only) |
| GET | `/api/exams` | `marks.enter`, `exams.manage` (staff only) |
| POST | `/api/exams` | `exams.manage` (staff only) |
| DELETE | `/api/exams/:id` | `exams.manage` (staff only) |
| GET | `/api/exams/:id` | `marks.enter`, `exams.manage` (staff only) |
| PUT | `/api/exams/:id/papers` | `exams.manage` (staff only) |
| DELETE | `/api/exams/papers/:id` | `exams.manage` (staff only) |
| GET | `/api/exams/papers/:id/marks` | `marks.enter`, `exams.manage` (staff only) |
| PUT | `/api/exams/papers/:id/marks` | `marks.enter`, `exams.manage` (staff only) |
| GET | `/api/exams/:id/report-cards.pdf` | `marks.enter`, `exams.manage` (staff only) |
| POST | `/api/exams/:id/publish` | `exams.manage` (staff only) |
| POST | `/api/exams/:id/unpublish` | `exams.manage` (staff only) |
| GET | `/api/fees/heads` | `fees.read` |
| POST | `/api/fees/heads` | `fees.write` |
| PUT | `/api/fees/heads/:id` | `fees.write` |
| GET | `/api/fees/structure` | `fees.read` |
| PUT | `/api/fees/structure` | `fees.write` |
| GET | `/api/fees/invoices` | `fees.read` |
| GET | `/api/fees/periods` | `fees.read` |
| GET | `/api/fees/invoices/:id` | signed in; checked inside the handler |
| POST | `/api/fees/invoices/generate` | `fees.write` |
| POST | `/api/fees/invoices/:id/discount` | `fees.write` |
| POST | `/api/fees/invoices/:id/cancel` | `fees.write` |
| POST | `/api/fees/invoices/:id/payments` | `fees.collect` |
| POST | `/api/fees/run-overdue` | `fees.write` |
| GET | `/api/fees/payments` | `fees.read` |
| GET | `/api/fees/payments/export.csv` | `reports.read` |
| GET | `/api/fees/invoices/:id/invoice.pdf` | signed in; checked inside the handler |
| GET | `/api/fees/payments/:id/receipt.pdf` | signed in; checked inside the handler |
| POST | `/api/payments/orders` | signed in; checked inside the handler |
| POST | `/api/payments/mock/:orderId/complete` | signed in; checked inside the handler |
| POST | `/api/payments/verify` | signed in; checked inside the handler |
| POST | `/api/payments/webhook/razorpay` | public (no sign-in) |
| GET | `/api/homework/sections` | `homework.write` (staff only) |
| GET | `/api/homework` | `academics.read` (staff only) |
| POST | `/api/homework` | `homework.write` (staff only) |
| DELETE | `/api/homework/:id` | `homework.write` (staff only) |
| GET | `/api/hr/me` | staff only; checked inside the handler |
| POST | `/api/hr/leaves` | staff only; checked inside the handler |
| POST | `/api/hr/leaves/:id/cancel` | staff only; checked inside the handler |
| GET | `/api/hr/leaves` | `hr.manage` (staff only) |
| POST | `/api/hr/leaves/:id/decide` | `hr.manage` (staff only) |
| GET | `/api/hr/attendance` | `hr.manage` (staff only) |
| PUT | `/api/hr/attendance` | `hr.manage` (staff only) |
| GET | `/api/platform/integrations` | platform admin |
| PUT | `/api/platform/integrations` | platform admin |
| POST | `/api/platform/integrations/push/generate` | platform admin |
| POST | `/api/platform/integrations/test` | platform admin |
| GET | `/api/leaves` | `leave.decide` (staff only) |
| POST | `/api/leaves/:id/decide` | `leave.decide` (staff only) |
| GET | `/api/messages/threads` | `messages.use` (staff only) |
| GET | `/api/messages/students/:id` | `messages.use` (staff only) |
| POST | `/api/messages/students/:id` | `messages.use` (staff only) |
| GET | `/api/parent/home` | parent (own children) |
| GET | `/api/parent/children/:id/attendance` | parent (own children) |
| GET | `/api/parent/children/:id/invoices` | parent (own children) |
| GET | `/api/parent/children/:id/timetable` | parent (own children) |
| GET | `/api/parent/children/:id/bus` | parent (own children) |
| GET | `/api/parent/children/:id/homework` | parent (own children) |
| GET | `/api/parent/children/:id/leaves` | parent (own children) |
| POST | `/api/parent/children/:id/leaves` | parent (own children) |
| POST | `/api/parent/leaves/:id/cancel` | parent (own children) |
| GET | `/api/parent/children/:id/results` | parent (own children) |
| GET | `/api/parent/children/:id/results/:examId/report-card.pdf` | parent (own children) |
| GET | `/api/parent/children/:id/messages` | parent (own children) |
| POST | `/api/parent/children/:id/messages` | parent (own children) |
| GET | `/api/parent/children/:id/pickup-passes` | parent (own children) |
| POST | `/api/parent/children/:id/pickup-passes` | parent (own children) |
| POST | `/api/parent/pickup-passes/:id/cancel` | parent (own children) |
| GET | `/api/parent/payments` | parent (own children) |
| GET | `/api/pickup/today` | `pickup.verify` (staff only) |
| GET | `/api/pickup/lookup` | `pickup.verify` (staff only) |
| POST | `/api/pickup/:id/confirm` | `pickup.verify` (staff only) |
| GET | `/api/platform/health` | platform admin |
| POST | `/api/platform/health/retry-jobs` | platform admin |
| GET | `/api/platform/plans` | platform admin |
| POST | `/api/platform/plans` | platform admin |
| PUT | `/api/platform/plans/:key` | platform admin |
| PUT | `/api/platform/gst` | platform admin |
| GET | `/api/platform/signups` | platform admin |
| GET | `/api/platform/overview` | platform admin |
| GET | `/api/platform/schools/:id` | platform admin |
| PUT | `/api/platform/schools/:id` | platform admin |
| POST | `/api/platform/schools/:id/admins` | platform admin |
| POST | `/api/platform/schools/:id/admins/:userId/reset-password` | platform admin |
| PATCH | `/api/platform/schools/:id/admins/:userId` | platform admin |
| GET | `/api/platform/admins` | platform admin |
| POST | `/api/platform/admins` | platform admin |
| PATCH | `/api/platform/admins/:id` | platform admin |
| POST | `/api/platform/admins/:id/reset-password` | platform admin |
| GET | `/api/platform/billing` | platform admin |
| POST | `/api/platform/announcements` | platform admin |
| GET | `/api/platform/audit` | platform admin |
| GET | `/api/public/plans` | public (no sign-in) |
| POST | `/api/public/signup` | public (no sign-in) |
| POST | `/api/public/signup/:id/pay` | public (no sign-in) |
| POST | `/api/public/signup/:id/test-pay` | public (no sign-in) |
| GET | `/api/public/signup/:id` | public (no sign-in) |
| GET | `/api/reports/attendance` | signed in; checked inside the handler |
| GET | `/api/reports/collection` | `reports.read` |
| GET | `/api/reports/defaulters` | `reports.read` |
| GET | `/api/platform/schools` | platform admin |
| POST | `/api/platform/schools` | platform admin |
| PATCH | `/api/platform/schools/:id` | platform admin |
| GET | `/api/school` | signed in; checked inside the handler |
| PUT | `/api/school` | `settings.write` |
| GET | `/api/settings` | `settings.read` |
| PUT | `/api/settings` | `settings.write` |
| DELETE | `/api/settings/:key` | `settings.write` |
| GET | `/api/students` | `students.read` |
| GET | `/api/students/export.csv` | `students.export` |
| GET | `/api/students/import/template.csv` | signed in; checked inside the handler |
| POST | `/api/students/import` | `students.write` |
| GET | `/api/students/:id` | `students.read` |
| POST | `/api/students` | `students.write` |
| PUT | `/api/students/:id` | `students.write` |
| POST | `/api/students/:id/guardians` | `students.write` |
| DELETE | `/api/students/:id/guardians/:guardianId` | `students.write` |
| GET | `/api/timetable/periods` | `academics.read` (staff only) |
| PUT | `/api/timetable/periods` | `timetable.manage` (staff only) |
| GET | `/api/timetable/sections/:id` | `academics.read` (staff only) |
| GET | `/api/timetable/mine` | `academics.read` (staff only) |
| GET | `/api/timetable/teachers` | `timetable.manage` (staff only) |
| PUT | `/api/timetable/sections/:id/slots` | `timetable.manage` (staff only) |
| GET | `/api/transport/routes` | `transport.manage` (staff only) |
| GET | `/api/transport/drivers` | `transport.manage` (staff only) |
| POST | `/api/transport/routes` | `transport.manage` (staff only) |
| PUT | `/api/transport/routes/:id` | `transport.manage` (staff only) |
| DELETE | `/api/transport/routes/:id` | `transport.manage` (staff only) |
| GET | `/api/transport/routes/:id` | `transport.manage` (staff only) |
| PUT | `/api/transport/routes/:id/stops` | `transport.manage` (staff only) |
| PUT | `/api/transport/riders/:id` | `transport.manage` (staff only) |
| DELETE | `/api/transport/riders/:id` | `transport.manage` (staff only) |
| GET | `/api/driver/today` | `transport.drive` (staff only) |
| POST | `/api/driver/trips` | `transport.drive` (staff only) |
| POST | `/api/driver/trips/:id/location` | `transport.drive` (staff only) |
| PUT | `/api/driver/trips/:id/riders/:studentId` | `transport.drive` (staff only) |
| POST | `/api/driver/trips/:id/end` | `transport.drive` (staff only) |
| GET | `/api/users` | `users.read` |
| POST | `/api/users` | `users.write` |
| PUT | `/api/users/:id` | `users.write` |
| POST | `/api/users/:id/reset-password` | `users.write` |
| GET | `/api/roles` | `users.read` |
| GET | `/api/roles/permissions` | signed in; checked inside the handler |
| POST | `/api/roles` | `roles.write` |
| PUT | `/api/roles/:id` | `roles.write` |
| DELETE | `/api/roles/:id` | `roles.write` |
