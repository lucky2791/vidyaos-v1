# Product overview

VidyaOS is a school management service sold to schools in India by Ethersoftex Pvt Ltd. One installation serves many schools. A school is the tenant.

## Business model as built

- A visitor picks a plan on the website, registers a school and pays; the school is created after the payment signature is verified. A plan marked free to start creates a trial without payment.
- Price is per student per year, with an optional yearly minimum, plus GST. Monthly costs one tenth of yearly.
- The platform admin creates and prices plans, and can also create schools by hand.
- Parents pay school fees inside the app (see risk C3 in [SECURITY_AUDIT.md](SECURITY_AUDIT.md)).

## Who uses it

| Role | Scope | Main work |
| --- | --- | --- |
| Platform admin | All schools | Schools, plans, signups, integrations, announcements, health, platform audit |
| School admin | One school | Everything in the school |
| Principal | One school | Oversight, approvals, circulars |
| Accountant | One school | Fees, invoices, payments, reports |
| Teacher | One school | Attendance, homework, marks, messages, pickup |
| Driver | One school | Bus trips |
| Parent | Own children, possibly in several schools | Attendance, fees, results, bus, messages |
| Website visitor | None | Reads the site, books a demo, registers |

There is no "organization" level above a school: a group that owns several schools has no single account.

## Features present

| Area | What it does |
| --- | --- |
| Students and academics | Years, classes, sections, holidays, admission, guardians, CSV import and export |
| Attendance | Section marking, offline marking, absence alerts |
| Fees | Heads, structure, invoices, late fee, counter and online payment, PDF invoice and receipt |
| Timetable, homework | Periods, entries, homework with notifications |
| Exams | Exams, papers, marks, grading, report card PDF with Hindi |
| Communication | Circulars with read receipts, parent–teacher messages, push, in-app inbox |
| Staff | Staff, roles, attendance, leave |
| Safety and transport | Pickup passes, bus routes, live trip |
| Reports and audit | Dashboards, reports, audit log |
| AI | Circular draft and "Ask Vidya" over class totals, monthly limit per school |
| Platform | Schools, plans, signups, billing estimate, announcements, health, integrations |

## Outside services

| Service | Used for | Set by |
| --- | --- | --- |
| Razorpay | School fees and website signup | Platform admin or env |
| SMS webhook | OTP | Platform admin or env |
| Web push (VAPID) | Notifications | Platform admin or env |
| Anthropic API | AI features | Platform admin |
| Resend | Website demo requests | Website env |
| OpenStreetMap tiles | Bus map | Build setting |

## Not present

Free-trial expiry, renewal, upgrade or downgrade by a school, recurring billing, SaaS tax invoices, refunds, plan-based feature limits, password reset by the user, single sign-on, multi-factor sign-in, email to schools, file uploads and storage, school data export or deletion, group-of-schools accounts, native mobile apps.
