# VidyaOS 1.0 — School Management SaaS (Phase 0–2)

VidyaOS is a multi-school SaaS by **Ethersoftex Pvt Ltd**. One codebase serves:

- a **laptop admin console** (sidebar, data tables, dashboards) for school admins, principals and accountants;
- an **app-like mobile UI** (bottom tabs, cards, bottom sheets) for parents, teachers and staff on phones;
- an **installable PWA** for Android, iPhone/iPad and desktop. It has its own icons and splash screens, opens standalone, works offline, syncs automatically and sends push notifications.

This release is the **Phase 0–2 slice** of the rebuild plan:

| Phase | Covers |
| --- | --- |
| Phase 0 — foundation | Tenants, auth, roles, settings, audit |
| Phase 1 — core school operations | Students, guardians, classes, attendance, calendar |
| Phase 2 — parent app + payments | Fees, invoices, online payment, receipts, circulars, push |

Every screen, button and form in this release talks to the real API and database.

---

## Added after 1.0 (Phase 3 and 4)

Timetable, homework, student leave, exams and marks (CBSE, custom or marks-only grading), report card PDF with Hindi text, parent to class teacher chat, staff leave and attendance, pickup QR, and a "Waiting for you" card for the owner or principal. Migrations `006` to `013`.

The platform admin also has an **Integrations** screen for the SMS, Razorpay, push and AI keys (secrets are stored encrypted; set `SECRETS_KEY` first). With an AI key saved, staff can draft a circular with Claude and check it before publishing, and staff with report access can **Ask Vidya** about the school. Ask Vidya sends the AI only class-wise totals and the typed question, never names or phone numbers.

**School buses:** routes, stops and riders; a driver screen to start a trip and mark who got on and off; parents follow the bus on a map. The driver's phone must keep the app open with the screen on. Demo driver: `driver@kvp.school`.

## Folders

| Folder | What it is |
| --- | --- |
| `backend/` | API, database migrations, background worker, tests, `.env`, `Dockerfile`, server files (`deploy/`), documentation (`docs/`) |
| `frontend/app/` | The school app (installable web app) used after signing in |
| `frontend/website/` | The public marketing website |

The project folder itself holds only `backend/` and `frontend/`. Paths and commands in this file are written from the project folder. `backend/start-local.ps1` starts everything. `backend/` and `frontend/` each have their own `package.json`: run `npm` commands inside them.

## One address

`backend/start-local.ps1` serves everything on one address:

| Path | What |
| --- | --- |
| `/` and the website pages | Public website |
| `/login`, `/register` | Sign in, and register a school |
| `/home` and the rest | The app after signing in |

On a server, put a reverse proxy in front: send the website paths listed in `frontend/app/src/website-paths.ts` to the website (`next start`) and everything else to the app.

## Run on Windows with one command

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1          # keeps data
powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -Reset   # fresh demo data
```

It needs PostgreSQL 18 installed in the default folder. It uses its own database in `..\vidyaos-localdb` and does not use the database named in `backend/.env`. Website: http://localhost:4173 · Login: http://localhost:4173/login

> **Careful:** `npm run db:reset` and `npm run test:e2e` erase whatever database `DATABASE_URL` points to.

## Use it on the local network (phones and other computers)

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\start-local.ps1 -Lan
```

The window shows the address, for example `https://192.168.0.100:4173`. HTTPS is needed because phones allow location (bus tracking), app install, offline use and notifications only on a secure page. The script makes a private certificate authority for this computer, limited to private network addresses; each device must trust it once.

1. **Allow it through the firewall** (once, in PowerShell opened *as Administrator*):
   `New-NetFirewallRule -DisplayName 'VidyaOS LAN' -Direction Inbound -Protocol TCP -LocalPort 4173 -Action Allow -Profile Private,Domain`
   Set the Wi-Fi network to **Private** in Windows network settings. (If Windows already asked about Node.js and you allowed it, devices may connect without this step.)
2. **On each device**, open `https://<address>:4173/vidyaos-ca.crt` (accept the warning this one time) and install it:
   - **Android:** Settings → search "CA certificate" → Install a certificate → CA certificate → choose the downloaded file.
   - **iPhone:** allow the download, then Settings → General → VPN & Device Management → install; then Settings → General → About → Certificate Trust Settings → turn it on.
   - **Windows PC:** double-click the file → Install Certificate → Current User → "Trusted Root Certification Authorities".
3. Open `https://<address>:4173`.

Good to know:

- No certificate wanted? Add `-Http` for `http://<address>:4173`. Phones then get **no bus location, app install, offline use or push**, and passwords cross the Wi-Fi unencrypted, so use it only with demo data on your own network. `http://localhost:4173` on the computer itself has everything.
- Add `-UseEnv` to use the database and keys in `backend/.env` instead of the local database. The script then never resets or migrates it: back it up and run `npm run db:migrate` in `backend/` yourself after an update. Background work (notifications, OTP, late fees) runs only if `backend/.env` has `RUN_WORKER_IN_PROCESS=true`.
- A backup is saved to `..\vidyaos-backups` at every start and once a day while the app runs (newest 14 kept). Copy that folder to another disk. To put one back: stop the app, then `powershell -ExecutionPolicy Bypass -File .\backend\deploy\local-restore.ps1 -File <file> -Yes`.
- The platform admin sees failed jobs, errors and the last backup under **System health**.
- The computer must stay on and awake. If its address changes, install links change; reserve the address in the router.
- Keep `..\vidyaos-localdb\lan\ca.key` private.
- With the demo database the login page lists the demo accounts and their password, and shows the OTP, so that testing is easy. Anyone on the network can therefore sign in, also as platform admin: use `-Lan` only on a network you trust, and do not enter real student data or real API keys into the demo database. With `-UseEnv` none of this is shown.
- Outside this network (parents at home, a bus on the road) the app cannot be reached. That needs a server with a domain: see `backend/docs/DEPLOYMENT.md`.

## Quick start (local)

Requirements: **Node 20+**, **PostgreSQL 14+** (16 recommended), Python 3 + Pillow (only to regenerate icons).

```bash
# 1. Install
(cd backend && npm ci)
(cd frontend && npm ci)

# 2. Database: an owner role that can create the app role
sudo -u postgres psql -c "create role vidya_owner login password 'vidya_owner_pw' createdb createrole;"
sudo -u postgres psql -c "create database vidyaos owner vidya_owner;"

# 3. Environment
cd backend
cp .env.example .env                       # then set JWT_SECRET (openssl rand -hex 32)
npm run vapid                              # paste the two VAPID_* lines into .env (push notifications)

# 4. Schema + demo data
npm run db:reset                           # migrate (fresh) + seed

# 5. Run (two terminals)
npm run dev                                # API      → http://localhost:4000  (docs: /api/docs)
cd ../frontend && npm run dev -w app       # Web/PWA  → http://localhost:5173  (second terminal)
```

To test the installable PWA and offline mode locally, use the production build. The service worker only runs in builds.

```bash
cd frontend && npm run build -w app && npm run preview -w app   # → http://localhost:4173
```

### Demo accounts

Every demo account uses the password **`Demo@123`**. With `backend/start-local.ps1` (or a build with `VITE_DEMO_MODE=true`) the login screen lists them all; tap one to fill it in.

| Role | Sign in with | What to try |
| --- | --- | --- |
| School admin | `admin@kvp.school` | Dashboard, students, fees, settings, roles, audit log |
| Principal | `principal@kvp.school` | Circulars, attendance for any day |
| Accountant | `accounts@kvp.school` | Invoices, counter payments, receipts, collection reports |
| Class teacher | `teacher@kvp.school` | Mark attendance, including offline on a phone |
| Parent (two schools) | `9876500001` | Mobile OTP login (the demo shows the code), school picker, two children, pay fees |
| Platform admin | `admin@ethersoftex.org` | All schools, onboard a new school, suspend, change plan |

The demo data covers two schools:

- **Kashi Vidya Peeth Public School (Varanasi):** 23 sections and about 620 students.
- **Gomti Valley Convent School (Lucknow):** about 100 students.

It also includes about 140 days of attendance, monthly invoices since April, about 6,000 payments, circulars with read receipts, and notifications. All dates are generated relative to *today*, so the demo always looks current.

---

## What is included

| Area | Features |
| --- | --- |
| **Auth & security** | Password + mobile OTP login; a person in several schools picks a profile at login. 15-minute access JWT plus rotating httpOnly refresh cookie; reuse of an old refresh token ends every session. OTP rate limits and 5-attempt lockout. Per-IP rate limits. bcrypt passwords. Helmet headers. |
| **Multi-tenancy** | Every school table is protected by **PostgreSQL row-level security**. The API connects as `vidya_app`, a role that cannot bypass RLS. The audit log is append-only at database level. |
| **Roles & permissions** | 21 permissions; system roles: admin, principal, accountant, teacher, parent. Custom roles are edited from a permission matrix and take effect on the next request. |
| **Settings-driven** | 18 school settings in one registry: late fee rule, grace days, edit window, gateway, partial payments, brand colour, OTP length, session days and more. The Settings screen is generated from the registry, so nothing is hardcoded. |
| **Students** | Search by name, admission number or parent phone. Filters, sort, pagination. Admit and edit. Guardians automatically get a parent login, and siblings share it. Bulk CSV import validates every row before saving. CSV export. Profile shows attendance calendar and fees. |
| **Attendance** | Class-teacher roster with Present, Absent, Late and Half-day. "All present" in one tap. Edit-window rules. Holidays. **Offline marking with automatic sync**, which is idempotent. Parents get a push when their child is absent. Month calendar, 30-day trend, low-attendance list. |
| **Fees** | Fee heads (monthly, quarterly, annual, one-time). Class × fee-head structure grid. Invoice generation per period, safe to re-run. Counter payments (cash, UPI, card, cheque, transfer) with partial payments. Concessions, cancel, automatic overdue with late fee. Gap-free invoice and receipt numbers. **PDF receipts** with the amount in words. |
| **Online payments** | Order → checkout → server-side signature check → receipt. Duplicate-safe. **Razorpay** adapter with a webhook, plus a clearly labelled **test gateway** for demos. Online payment can be switched off per school. |
| **Circulars** | Audience: everyone, parents, staff or selected classes. Priority. Push and in-app notification to the audience. Read receipts and reach. Share. Withdraw. |
| **Notifications** | In-app inbox and Web Push (VAPID). Fee reminders N days before the due date. Absence alerts. Payment confirmations. |
| **Dashboards & reports** | Role-aware dashboards: KPIs, collection trend, payment-method split, attendance trend, sections pending, defaulters, low attendance. Reports for attendance, fee collection and defaulters, each with CSV export. |
| **Platform console** | Ethersoftex admin: all schools with usage, onboard a school in one step (roles, year and admin created), suspend or reactivate, change plan. |
| **PWA** | Manifest with any and maskable icons, shortcuts and screenshots. 15 iOS splash screens. Standalone mode. Custom service worker: precached app shell, offline navigation, Background Sync replay, push, and an update prompt. |
| **Quality** | 55 API tests (Vitest, real Postgres) and 28 Playwright E2E runs (14 scenarios × desktop 1440×900 and mobile Pixel 7), including offline attendance sync, offline app start, online payment and a no-sideways-scroll check of every screen. OpenAPI 3 docs at `/api/docs`. |

---

## Checking everything

`powershell -ExecutionPolicy Bypass -File .\backend\check.ps1` runs lint, type checks, API tests and builds (add `-Browser` for the browser tests). Set `DATABASE_URL` and `DATABASE_URL_APP` to a local database first: the tests erase it.

## School web addresses

A school picks a short name under Settings → School profile and signs in at `<name>.BASE_DOMAIN`. With `start-local.ps1` that is `http://<name>.localhost:4173`, on this computer only.

## Project layout

```
vidyaos/
├─ backend/                   Fastify + TypeScript API (modular monolith)
│  ├─ start-local.ps1         starts everything on this computer
│  ├─ src/                    app.ts, config.ts, core/, modules/<name>/, jobs/, scripts/
│  ├─ migrations/             SQL per module
│  ├─ test/                   Vitest API + rule tests
│  ├─ deploy/                 docker-compose, Caddyfile, nginx, systemd, backup and LAN scripts
│  ├─ docs/                   deployment, architecture, API, project status
│  ├─ Dockerfile
│  └─ .env.example
└─ frontend/
   ├─ app/                    React 18 + Vite PWA (src/, public/, e2e/)
   └─ website/                Next.js public website (app/, components/, content/)
```

## Commands

| In | Command | What it does |
| --- | --- | --- |
| `backend/` | `npm run dev` | API with reload, worker inside the process (`RUN_WORKER_IN_PROCESS=true`) |
| `backend/` | `npm run db:migrate` / `db:seed` / `db:reset` | Schema, demo data, or both from scratch |
| `backend/` | `npm test` | API test suite. Uses a separate `<db>_test` database that is reset on every run. |
| `backend/` | `npm run build` | Production build (`backend/dist`) |
| `backend/` | `npm run openapi` | Writes `docs/openapi.json` |
| `frontend/` | `npm run build` | Production builds of the app and the website |
| `frontend/` | `npm run test:e2e` | Browser tests on desktop + mobile. Set `PW_CHROME_PATH` to use an installed Chrome. |
| `frontend/` | `npm run icons -w app` | Regenerates icons and splash screens from the logo |

For the API test database, create it once:

```bash
sudo -u postgres psql -c "create database vidyaos_test owner vidya_owner;"
```

The Docker image needs both folders, so build it from the project folder: `docker build -f backend/Dockerfile -t vidyaos:1.0 .`

See **backend/docs/DEPLOYMENT.md** for production, and **backend/docs/ARCHITECTURE.md** for how the pieces fit together and why.
#   v i d y a - o s - s e r v i c e  
 