# Implementation changelog

## 29 Nov 2026 — folder layout

- The project folder now holds only `backend/` and `frontend/`; the README is in `backend/`, and each folder has its own `.gitignore`.
- `backend/` and `frontend/` each have their own `package.json` and lock file; locked versions are unchanged.
- Moved into `backend/`: `.env`, `.env.example`, `Dockerfile`, `deploy/`, documentation, `start-local.ps1`, `README.md`.
- No change to features, API or database.
- Not tried: Docker build and server deployment files.

## 29 Nov 2026 — architecture audit (read-only)

- Added the documents in `backend/docs/saas/`; refreshed `backend/docs/openapi.json`.
- **No finding has been fixed.** Start with Phase 0 in [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

## 30 Nov 2026 — Phase 0 security fixes

- **What:** audit findings C1, C2, H1, H2 (app checks), H3, H4, M4, M5, M6. No database migration; no API paths changed.
- **Behaviour changes to know about:**
  - Schools on the test gateway show no online "Pay" unless `FEE_TEST_PAYMENTS=true` (never in production).
  - Staff who are not School Admin can only give, edit or reset what is within their own permissions; nobody changes their own role.
  - Ten wrong passwords lock that account for 15 minutes.
  - `db:reset` and `db:seed` refuse a database on another computer.
  - Production refuses to start with `OTP_DEV_ECHO=true`.
  - The login screen lists demo accounts only when built with `VITE_DEMO_MODE=true`.
  - `TRUST_PROXY` (default `loopback`) must suit the hosting, or all users may share one sign-in limit.
- **Verified:** 130 API tests including 16 new ones; the audit probes no longer succeed; browser tests.
- **Not verified:** a real deployment behind Caddy, nginx or a hosting platform.

## 30 Nov 2026 — Phase 1: isolation and sign-in

- **What:** composite same-school keys (migration 016, 61 references); two-step sign-in with an authenticator app (migration 017); password reset by OTP.
- **Migration:** back up, run `npm run db:check-tenants` (reads only), then `npm run db:migrate`. Migration 016 stops and names the rows if any cross schools.
- **Settings:** `REQUIRE_PLATFORM_2FA`. Authenticator secrets are encrypted with `SECRETS_KEY` (or `JWT_SECRET`): changing that key means setting two-step up again.
- **Lost phone:** an administrator's password reset also switches two-step off. For the only platform admin: `update users set totp_enabled_at = null, totp_secret = null where email = '...';`
- **Needs:** password reset sends an SMS, so the SMS provider must be connected on a real server.
- **Verified:** 140 API tests and the browser tests; a new school table without a same-school key fails a test.

## 30 Nov 2026 — website search visibility and enquiries

- **What:** website SEO/AEO changes (see `frontend/website/docs/SEO.md`); demo requests saved (migration 018) and shown with their source under Website in the platform console; SEO and speed check scripts; `SEO_REPORT_DIR`.
- **Changed behaviour:** most state pages, category listings, privacy and terms are no longer offered to search engines. The demo form succeeds when the API saves the request, even without email.
- **Personal data:** enquiries hold names and phone numbers; only platform admins see them and can delete them. Mention this in the privacy policy.

## 30 Nov 2026 — Phase 2: fee money and plans

- **What:** schools collect fees with their own Razorpay keys (migration 019); plan states, student limit and renewal; platform can set paid-until.
- **Breaking for a live installation that collected fees with the platform's Razorpay keys:** online payment stops until each school saves its own keys and sets its webhook to `/api/payments/webhook/razorpay/<school id>`.
- **Existing schools:** those with a `paid_until` in the past by more than the grace days become read-only. Check before migrating: `select name, paid_until from schools where paid_until < current_date - 15;`
- **Settings:** `SUBSCRIPTION_GRACE_DAYS`.
- **Not tried:** a real Razorpay account (tests use signatures and the test gateway).

## 30 Nov 2026 — fee payment choice at onboarding

- Website registration and platform onboarding ask how parents will pay (own Razorpay, counter only, decide later). No migration.

## 30 Nov 2026 — remaining medium findings

- Late online payments are noted for review; plan reminders; daily clean-up of old data; API docs off in production (`API_DOCS`); school data download (Settings → School profile). No migration.

## 30 Nov 2026 — quality, plan modules, invoices, school look and address

- **Migrations:** 020 (plan modules, platform invoices), 021 (school logos), 022 (school subdomain).
- **Quality:** lint in both folders; `backend/check.ps1` runs every check; `deploy/github-actions.yml` is ready but not switched on; Content Security Policy on production.
- **Plans:** a plan can leave out modules (default: none). Tax invoices for plan payments once a GSTIN is saved under Plans & sales; have an accountant check the format.
- **Schools:** own logo and colour on screens, fee documents, report cards and printed lists; own web address `<name>.BASE_DOMAIN` (needs wildcard DNS and certificates on a real server).

## 30 Nov 2026 — providers chosen by the platform admin

- **Migrations:** 023 (logo storage), 024 (school gateway provider and mode).
- **Payments:** Cashfree beside Razorpay, for plan payments and for each school's own account. Cashfree has a Test/Live choice; Razorpay's key decides it.
- **SMS:** SMS Fortius (DLT OTP template), Fast2SMS, Twilio, own webhook. **Email:** SMTP, Resend, SendGrid, Brevo, Postmark; password reset by email and a welcome email.
- **Pictures:** database, server folder, S3-compatible, Cloudinary, Azure Blob. **AI:** Claude, OpenAI, Gemini, Groq, Mistral, OpenRouter, DeepSeek, any OpenAI-compatible address.
- **Not verified against the real services:** every provider above was tested with stand-ins only. Try each with real keys before relying on it. For Gemini and OpenRouter the answer-length parameter name was not confirmed in their documentation.
- MSG91 and Mailgun have no dedicated entry (their API documents could not be read): use the SMS webhook and SMTP.

## 30 Nov 2026 — accounting

- **Migration:** 025 (payment reversals, income and expense entries, offline plan payments, cancelled bills can be raised again).
- **Added:** payment reversal and refund record; expense and income entries; day book, fee statement, fee heads, dues by age, registers; platform revenue, GST register, renewals, offline plan payment, missing tax invoices.
- **Fixed:** a lowered concession left a bill marked paid; invoice totals counted cancelled bills; payment dates followed the server time zone, not the school's; a cancelled bill blocked a new one; the billing screen said no tax invoices were raised; a Cashfree alert named Razorpay.
- **Limits:** see [ACCOUNTING.md](../ACCOUNTING.md).

## 30 Nov 2026 — teacher privacy

- A teacher saw every student of the school with parents' phones, addresses and fee dues. Now: only sections they head or teach; parents' contacts to the class teacher only; fee figures only with the fees permission. Applies to the student list and profile, search, export, attendance roster, calendar, trend and report.

## 30 Nov 2026 — fee options

- **Migration:** 026 (student fees, standing concessions, payments taken together).
- A fee for one student only; a concession applied to every new bill; a single extra bill; old dues from a CSV; one collection and receipt for a family; bills made automatically on a chosen day.
- Not included: advance or wallet balance.

## 30 Nov 2026 — promotion and certificates

- **Migration:** 027 (category, APAAR ID, PEN, previous school; class history; certificates).
- Section-wise promotion with students held back, passing out and undo; transfer, bonafide and character certificates; identity cards; admit cards.
- Aadhaar numbers are not stored. Compare the transfer certificate with the board's required format. No student photographs yet: cards have a box for one.

## 30 Nov 2026 — owner and teacher controls

- **Migration:** 028 (approvals, cash closings, section notices, report card remarks, student notes, substitutions).
- Optional administrator approval for concessions and reversals; daily cash closing; daily summary email; class teacher notices, remarks and notes; substitute teachers who can mark the covered section that day; optional parent messaging for subject teachers.
- Not included: homework attachments or hand-in record, co-scholastic grades.

## 30 Nov 2026 — website deployment and wording

- The public website was missing from the server setup. Added its image, compose service and Caddy and nginx routing, with a test that they match the local preview. Not tried: Docker is not installed on the development computer.
- Website mentions accounts, the new fee, student and teacher features and Cashfree; privacy page mentions Google Maps; Premium no longer lists school colours.

Add an entry for each change: what changed, why, migration steps, and how it was verified.
