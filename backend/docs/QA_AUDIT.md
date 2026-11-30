# VidyaOS quality and security audit

30 November 2026. Branch `qa-audit` (from `orm-drizzle`). Issues were recorded here before any code was changed; the status column and the "After the fixes" section were filled in afterwards.

## Summary

<!-- SUMMARY -->

## What was tested, and how

| Area | Method | Status |
|---|---|---|
| Unit and API tests | 229 existing backend tests | Tested |
| Browser journeys | 74 existing Playwright tests (desktop and phone) | Tested |
| Access without signing in | 247 protected operations called with no token | Tested |
| Tenant isolation | 204 operations by school B's administrator using school A's ids; 58 tenant tables of school A compared before and after | Tested |
| Roles | Parent, driver and teacher against every write operation, then valid bodies for the ones that were not conclusive | Tested |
| Bad input | 1,952 requests with wrong types, SQL and script strings, very long text, NUL bytes, bad ids | Tested |
| Concurrency | Same payment, admission, bill run, leave, cash closing, certificate, charge and online confirmation sent many times at once | Tested |
| Sessions and sign-in | Rotation, reuse, logout, forged tokens, OTP guessing, weak passwords, CSRF, CORS | Tested |
| Screens | 340 views: 6 roles and a visitor at 360, 768, 1366 and 1920 px; overflow, broken text, failed requests, axe accessibility, touch targets | Tested (Chromium only) |
| Database | Primary keys, row security, app role rights, indexes, query plans | Tested |
| Speed | One large school: 5,133 students, 1.0 million attendance marks, 50,600 bills, 41,400 payments; then 10, 50 and 150 simultaneous users for 20 s each | Tested on a developer laptop; absolute numbers will differ on a server |
| Dependencies and secrets | `npm audit`; search of tracked files and git history | Tested |

All destructive testing used new local databases (`vidyaos_qa`, `vidyaos_perf`). The live database was not touched.

### Not tested, blocked or simulated

| Item | State |
|---|---|
| Razorpay, Cashfree, SMS, email, push, S3/Cloudinary/Azure, AI providers | **Blocked**: no real keys. Payments were **simulated** with the built-in test gateway. |
| Docker, Caddy, nginx, a real server, HTTPS certificates | **Blocked**: Docker is not installed here |
| Safari, Firefox, real Android and iPhone devices, installing the PWA on a phone | Not tested |
| Screen readers and full keyboard use | Not tested (automated rules only) |
| Load from many machines, long-running memory growth over hours | Not tested |
| Backup restore, migration of the live database | Not tested |
| Every button on every screen by hand | Not done. Screens were opened and inspected; actions were exercised through the browser tests and the API. |

## Findings

Severity: **Critical** stops the product working or exposes data; **High** realistic attack, data exposure or serious failure; **Medium** wrong behaviour users will meet; **Low** hardening and polish.

| Id | Severity | Finding |
|---|---|---|
| C1 | Critical | On a production server every page of the web app answers 500, so nobody can open the app. The Docker image serves the app this way. Already present before this branch. |
| H1 | High | Signing out while offline shows the sign-in page, but when the connection returns the same account is signed in again without a password. On a shared phone the next person gets it. |
| H2 | High | One-time codes can be guessed for ever: 15 wrong guesses every 10 minutes, counted afresh for each new code. A school can set 4-digit codes, which gives about a 20% chance per day of taking over an account, including password reset for staff without two-step sign-in. |
| H3 | High | Row security is written in a form PostgreSQL cannot use an index for, so queries read other schools' rows and throw them away. Speed depends on the size of the whole platform, not of the school. No data is shown to the wrong school. |
| H4 | High | The full data export builds the whole school in memory (361 MB for the large school, 20 s). While it runs other people wait up to 6.6 s, and a larger school can exhaust the server's memory. |
| M1 | Medium | A date that does not exist (31 February, month 13) gives "Something went wrong" (500). |
| M2 | Medium | Request limits are counted per internet address. A school behind one connection shares them: 10 sign-ins a minute for everyone, 10 class notices in 10 minutes for all teachers together, 600 requests a minute in all. |
| M3 | Medium | Changing your password also signs out the device you are using, about 15 minutes later, although the screen says "other devices". |
| M4 | Medium | Work saved while offline (attendance) is not tied to a person. After sign-out the next user of the phone sends it under their own name. |
| M5 | Medium | A counter payment can be given any past date (accepted for 2001), changing day books that were already closed. |
| M6 | Medium | The day book and some reports send every row at once (10 MB for 8 months), which is slow on a phone. |
| M7 | Medium | Small grey text has contrast 3.2 to 3.3 to 1; the accessibility standard asks 4.5. Found on 149 screen views. |
| L1 | Low | A hidden NUL character in text gives 500. |
| L2 | Low | Sign-in takes 173 ms for an existing account and 8 ms for an unknown one, which tells them apart. |
| L3 | Low | The fourth OTP request is refused for a registered number but never for an unknown one, which tells them apart. |
| L4 | Low | Passwords such as `aaaaaaaa`, `12345678` and `password` are accepted. |
| L5 | Low | Deleting a holiday, section or bus rider that does not exist reports success and writes "deleted" in the audit log. |
| L6 | Low | A name made of spaces is accepted for a student or a class. |
| L7 | Low | A date of birth in the future is accepted. |
| L8 | Low | Private answers carry no `Cache-Control`, so a shared computer or proxy may keep them. |
| L9 | Low | The web app's source maps are built for production, so anyone can read the original source once C1 is fixed. |
| L10 | Low | Accessibility: no main landmark on several pages, heading levels skipped, meters without names, the parent calendar has a wrong ARIA structure, scrollable tables cannot be reached by keyboard, one empty table header. |
| L11 | Low | Some touch targets on a phone are under 32 px: website header and footer links (17 px high), filter chips, theme buttons. |
| L12 | Low | Several foreign keys have no index, for example `payments.student_id`, `students.class_id`. |
| L13 | Low | The website's Next.js brings an old `postcss` that `npm audit` rates high. It processes only the project's own CSS at build time, so the practical risk is small. |
| L14 | Low | When a payment gateway refuses a request, up to 300 characters of its reply are sent to the browser. |
| R1 | Risk | With Razorpay, a signed checkout reply shows the payment was authorised. If a school's account is set to capture manually, the app would record money that is later returned. |

### C1 · Critical

On a production server every page of the web app answers 500, so nobody can open the app. The Docker image serves the app this way. Already present before this branch.

- **Where:** [app.ts:224](../../backend/src/app.ts#L224)
- **Steps / evidence:** Run the server with `NODE_ENV=production SERVE_WEB_DIST=../frontend/app/dist` and open `/login`. Log: `res.setHeader is not a function`. Evidence: [screenshot](qa-evidence/C1-production-web-500.png). The old test checked the policy header but not the status.
- **Recommended fix:** Use `reply.header` (the file server now passes the reply). Test that the page, the service worker and a script file answer 200.
- **Status:** <!-- S:C1 -->open

### H1 · High

Signing out while offline shows the sign-in page, but when the connection returns the same account is signed in again without a password. On a shared phone the next person gets it.

- **Where:** [auth.tsx:140](../../frontend/app/src/lib/auth.tsx#L140)
- **Steps / evidence:** Sign in, switch the network off, press Sign out, switch it on, open `/home`. Reproduced in the browser.
- **Recommended fix:** Remember that a sign-out is waiting, and finish it before restoring any session.
- **Status:** <!-- S:H1 -->open

### H2 · High

One-time codes can be guessed for ever: 15 wrong guesses every 10 minutes, counted afresh for each new code. A school can set 4-digit codes, which gives about a 20% chance per day of taking over an account, including password reset for staff without two-step sign-in.

- **Where:** [auth.service.ts:132](../../backend/src/modules/auth/auth.service.ts#L132), [registry.ts:156](../../backend/src/modules/settings/registry.ts#L156)
- **Steps / evidence:** Request a code, send 5 wrong ones, repeat: 15 accepted per 10 minutes with no further block.
- **Recommended fix:** Count wrong guesses per number over 24 hours and stop. Consider removing the 4-digit choice.
- **Status:** <!-- S:H2 -->open

### H3 · High

Row security is written in a form PostgreSQL cannot use an index for, so queries read other schools' rows and throw them away. Speed depends on the size of the whole platform, not of the school. No data is shown to the wrong school.

- **Where:** `migrations/*.sql` (`apply_tenant_policy`)
- **Steps / evidence:** As the app role for the small school, `explain analyze select count(*) from payments`: `Rows Removed by Filter: 40412`. With the policy written as `school_id = (select app_school_id())` the index condition is used (61 ms to 25 ms).
- **Recommended fix:** Separate the platform role from the school role so each policy is a plain equality. This changes the security design: decide and review before doing it.
- **Status:** <!-- S:H3 -->open

### H4 · High

The full data export builds the whole school in memory (361 MB for the large school, 20 s). While it runs other people wait up to 6.6 s, and a larger school can exhaust the server's memory.

- **Where:** [export.routes.ts:36](../../backend/src/modules/schools/export.routes.ts#L36)
- **Steps / evidence:** Large test school, `GET /api/school/data-export`.
- **Recommended fix:** Produce the file in the background, table by table in batches, and offer it for download.
- **Status:** <!-- S:H4 -->open

### M1 · Medium

A date that does not exist (31 February, month 13) gives "Something went wrong" (500).

- **Where:** [util.ts:40](../../backend/src/core/util.ts#L40)
- **Steps / evidence:** `POST /api/holidays {"date":"2026-02-31"}`; `GET /api/reports/day-book?from=2026-13-01`.
- **Recommended fix:** Check that the date exists, and answer 400.
- **Status:** <!-- S:M1 -->open

### M2 · Medium

Request limits are counted per internet address. A school behind one connection shares them: 10 sign-ins a minute for everyone, 10 class notices in 10 minutes for all teachers together, 600 requests a minute in all.

- **Where:** [app.ts:108](../../backend/src/app.ts#L108), [config.ts:70](../../backend/src/config.ts#L70)
- **Steps / evidence:** One teacher uses up the notice limit; the principal on the same address then gets 429.
- **Recommended fix:** Count signed-in requests per user; raise the sign-in limit for shared addresses (accounts are already protected one by one). Owner to choose the numbers.
- **Status:** <!-- S:M2 -->open

### M3 · Medium

Changing your password also signs out the device you are using, about 15 minutes later, although the screen says "other devices".

- **Where:** [auth.service.ts:265](../../backend/src/modules/auth/auth.service.ts#L265)
- **Steps / evidence:** Change password, then refresh the session on the same device: 401.
- **Recommended fix:** Keep the current session and end the others.
- **Status:** <!-- S:M3 -->open

### M4 · Medium

Work saved while offline (attendance) is not tied to a person. After sign-out the next user of the phone sends it under their own name.

- **Where:** [outbox.ts:68](../../frontend/app/src/lib/outbox.ts#L68), [sw.ts](../../frontend/app/src/sw.ts)
- **Steps / evidence:** Found by reading the code.
- **Recommended fix:** Store who saved each item and send only that person's items.
- **Status:** <!-- S:M4 -->open

### M5 · Medium

A counter payment can be given any past date (accepted for 2001), changing day books that were already closed.

- **Where:** [fees.routes.ts:205](../../backend/src/modules/fees/fees.routes.ts#L205)
- **Steps / evidence:** `POST /api/fees/invoices/{id}/payments` with `paidAt` in 2001: 201.
- **Recommended fix:** Decide how far back an entry may go and who may do it. Not changed: this is a business rule.
- **Status:** <!-- S:M5 -->open

### M6 · Medium

The day book and some reports send every row at once (10 MB for 8 months), which is slow on a phone.

- **Where:** [accounts.routes.ts:152](../../backend/src/modules/accounts/accounts.routes.ts#L152)
- **Steps / evidence:** Large test school.
- **Recommended fix:** Page the rows on screen; keep the full file for export.
- **Status:** <!-- S:M6 -->open

### M7 · Medium

Small grey text has contrast 3.2 to 3.3 to 1; the accessibility standard asks 4.5. Found on 149 screen views.

- **Where:** [tokens.css:26](../../frontend/app/src/styles/tokens.css#L26)
- **Steps / evidence:** [screenshot](qa-evidence/M-contrast-dashboard.png): menu group names, hints.
- **Recommended fix:** Darken the colour token.
- **Status:** <!-- S:M7 -->open

### L1 · Low

A hidden NUL character in text gives 500.

- **Where:** [app.ts:176](../../backend/src/app.ts#L176)
- **Steps / evidence:** `POST /api/subscription/test-pay {"gatewayOrderId":"\u0000"}`.
- **Recommended fix:** Refuse such input with 400.
- **Status:** <!-- S:L1 -->open

### L2 · Low

Sign-in takes 173 ms for an existing account and 8 ms for an unknown one, which tells them apart.

- **Where:** [auth.service.ts:98](../../backend/src/modules/auth/auth.service.ts#L98)
- **Steps / evidence:** Time five tries of each.
- **Recommended fix:** Do the same password work either way.
- **Status:** <!-- S:L2 -->open

### L3 · Low

The fourth OTP request is refused for a registered number but never for an unknown one, which tells them apart.

- **Where:** [auth.service.ts:115](../../backend/src/modules/auth/auth.service.ts#L115)
- **Steps / evidence:** Ask four times for each.
- **Recommended fix:** Apply the same limit to both.
- **Status:** <!-- S:L3 -->open

### L4 · Low

Passwords such as `aaaaaaaa`, `12345678` and `password` are accepted.

- **Where:** [auth.routes.ts:89](../../backend/src/modules/auth/auth.routes.ts#L89)
- **Steps / evidence:** Change password to one of them.
- **Recommended fix:** Refuse very common and single-character passwords.
- **Status:** <!-- S:L4 -->open

### L5 · Low

Deleting a holiday, section or bus rider that does not exist reports success and writes "deleted" in the audit log.

- **Where:** [academics.routes.ts:170](../../backend/src/modules/academics/academics.routes.ts#L170), [academics.routes.ts:142](../../backend/src/modules/academics/academics.routes.ts#L142), [transport.routes.ts:189](../../backend/src/modules/transport/transport.routes.ts#L189)
- **Steps / evidence:** `DELETE /api/holidays/{random id}`: 200.
- **Recommended fix:** Answer 404 when nothing was removed.
- **Status:** <!-- S:L5 -->open

### L6 · Low

A name made of spaces is accepted for a student or a class.

- **Where:** [students.routes.ts:24](../../backend/src/modules/students/students.routes.ts#L24), [academics.routes.ts:78](../../backend/src/modules/academics/academics.routes.ts#L78)
- **Steps / evidence:** Create with `"   "`: 201.
- **Recommended fix:** Trim before checking the length.
- **Status:** <!-- S:L6 -->open

### L7 · Low

A date of birth in the future is accepted.

- **Where:** [students.routes.ts:27](../../backend/src/modules/students/students.routes.ts#L27)
- **Steps / evidence:** `dob: 2090-01-01`: 201.
- **Recommended fix:** Refuse future dates.
- **Status:** <!-- S:L7 -->open

### L8 · Low

Private answers carry no `Cache-Control`, so a shared computer or proxy may keep them.

- **Where:** [app.ts:94](../../backend/src/app.ts#L94)
- **Steps / evidence:** Look at the headers of `/api/students`.
- **Recommended fix:** Send `no-store` on API answers that do not set their own.
- **Status:** <!-- S:L8 -->open

### L9 · Low

The web app's source maps are built for production, so anyone can read the original source once C1 is fixed.

- **Where:** [vite.config.ts:40](../../frontend/app/vite.config.ts#L40)
- **Steps / evidence:** Request `assets/index-*.js.map`.
- **Recommended fix:** Do not publish them.
- **Status:** <!-- S:L9 -->open

### L10 · Low

Accessibility: no main landmark on several pages, heading levels skipped, meters without names, the parent calendar has a wrong ARIA structure, scrollable tables cannot be reached by keyboard, one empty table header.

- **Where:** web app and website
- **Steps / evidence:** axe run on 340 views.
- **Recommended fix:** Fix the shared components.
- **Status:** <!-- S:L10 -->open

### L11 · Low

Some touch targets on a phone are under 32 px: website header and footer links (17 px high), filter chips, theme buttons.

- **Where:** web app and website
- **Steps / evidence:** Measured at 360 px.
- **Recommended fix:** Give them more height.
- **Status:** <!-- S:L11 -->open

### L12 · Low

Several foreign keys have no index, for example `payments.student_id`, `students.class_id`.

- **Where:** `migrations/`
- **Steps / evidence:** Query of `pg_constraint` against `pg_index`.
- **Recommended fix:** Add indexes.
- **Status:** <!-- S:L12 -->open

### L13 · Low

The website's Next.js brings an old `postcss` that `npm audit` rates high. It processes only the project's own CSS at build time, so the practical risk is small.

- **Where:** `frontend/website/package.json`
- **Steps / evidence:** `npm audit --omit=dev` in `frontend`.
- **Recommended fix:** Upgrade Next.js when moving to its next major version, then retest the website.
- **Status:** <!-- S:L13 -->open

### L14 · Low

When a payment gateway refuses a request, up to 300 characters of its reply are sent to the browser.

- **Where:** [gateways.ts:37](../../backend/src/modules/fees/gateways.ts#L37)
- **Steps / evidence:** Found by reading the code.
- **Recommended fix:** Log it; send only the message.
- **Status:** <!-- S:L14 -->open

### R1 · Risk

With Razorpay, a signed checkout reply shows the payment was authorised. If a school's account is set to capture manually, the app would record money that is later returned.

- **Where:** [gateways.ts:42](../../backend/src/modules/fees/gateways.ts#L42)
- **Steps / evidence:** **Untested**: needs a real account.
- **Recommended fix:** Confirm the payment status with Razorpay, or require automatic capture in the set-up instructions.
- **Status:** <!-- S:R1 -->open

## What passed

- No protected operation answered without a token.
- School B could not read or change anything of school A. (Its own export lists its own audit entries, which carry the ids it had sent: see L5.)
- Parents, drivers and teachers got 403 on staff operations.
- 10 payments of one bill at once: one accepted, 9 refused. 8 same admission numbers: one saved. 4 bill runs at once: nobody billed twice. 8 confirmations of one online payment: one payment. 6 transfer certificates at once: one. 10 pickup passes at once with a limit of 3: three.
- A wrong payment signature, an unsigned webhook and another person confirming a parent's order were refused.
- Refresh tokens rotate; reuse of an old one ends the session. Unsigned and `alg: none` tokens are refused. A cookie alone cannot change data, and foreign origins get no CORS permission.
- Spreadsheet formulas are neutralised in CSV exports.
- No tracked secrets and no `.env` in git history. Backend dependencies: 0 known vulnerabilities.
- No screen scrolled sideways at any size, and none showed `NaN`, `undefined` or an invalid date.
- Every tenant table has row security; the app's database role is not a superuser, cannot bypass row security and owns no table.

## Speed (large school, one user at a time)

| Screen | Time | Size |
|---|---|---|
| Dashboard (first load) | 1.1 s | 9 KB |
| Attendance trend, 90 days | 0.7 s | 5 KB |
| Day book, 8 months | 0.6 s | **10 MB** |
| Payments export (CSV) | 0.6 s | 6 MB |
| Attendance report | 0.4 s | 1.2 MB |
| Payments list, invoices list | 0.2 to 0.3 s | 10 KB |
| Students list, search, profile, roster | under 0.1 s | |
| **Full data export** | **19 to 20 s** | **361 MB** |

| Simultaneous users | Requests per second | Median | 95% under | Failures | Server memory |
|---|---|---|---|---|---|
| 10 | 45 | 41 ms | 1.4 s | 0 | 68 MB |
| 50 | 48 | 1.0 s | 2.2 s | 0 | 184 MB |
| 150 | 54 | 3.1 s | 4.3 s | 0 | 190 MB |

One API process, database pool of 10, everything on one laptop. Throughput levels off near 50 requests a second there.

## Code and architecture

- About 12,200 lines of backend code, 10,900 of web app, 2,200 of website, 5,200 of tests. Strict TypeScript on. Modules are split consistently.
- `any` appears 48 times in the backend and 143 times in the web app: screens receive untyped data, so a renamed field is caught only by tests. Generating the app's types from the API description would close this.
- Unused: the `@types/bcryptjs` dev dependency and about 16 exports used only inside their own file.
- Continuous integration is written (`deploy/github-actions.yml`) but cannot run: there is no remote repository.
- `exams.routes.ts` and some other route files hold the business logic directly; the `*.service.ts` split described in the architecture notes is not followed everywhere.
- Failed-login counts, the summary cache and rate limits are kept in memory: with two API servers each counts separately.

## Incident during the audit

While installing the accessibility checker, npm added it to `C:\Users\Ethersoftex\package.json` (a project file in the home folder, outside this repository). It was removed again; the dependency list is as before. `package-lock.json` there may differ slightly.

<!-- AFTER -->
