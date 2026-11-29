# VidyaOS — Project status (ab tak kya hua, kya bacha hai)

**Product:** VidyaOS, a school management SaaS by Ethersoftex Pvt Ltd.
**Updated:** 29 Nov 2026
**Current version:** v1.0, the Phase 0–2 slice of the rebuild

---

## 1. Short summary

| Item | Status |
| --- | --- |
| DB design, API contracts, iOS design (v0.4–v0.5) | ✅ Ho gaya (purana version) |
| Purana backend (NestJS) + PWA batch 1 (6 screens) — v0.5 | ✅ Deliver ho gaya. Code ab is workspace me nahi hai; ZIPs aapke paas hain. |
| Walkthrough videos, shorts, presenter versions | ✅ Ho gaya |
| Final development plan (rebuild, 24 weeks, 6 phases) | ✅ Doc ready |
| **v1.0 rebuild — Phase 0, 1, 2** | ✅ **Ho gaya.** Tested, ZIP deliver hui. |
| v1.0 — Phase 3, 4, 5 + pilot + launch | ⏳ **Baaki hai** |

---

## 2. Ab tak kya kya hua (timeline)

### A. Pehla version (v0.4 – v0.5)

1. **Backend v0.4.** NestJS modular monolith, with:
   - PostgreSQL row-level security (RLS) for multi-tenancy;
   - Redis, S3/KMS, worker and realtime (Socket.IO);
   - 138 API paths, OpenAPI contracts.
   - Tests: 356 DB QA checks, 75 E2E, 27 unit.
2. **README** for the backend.
3. **PWA batch 1 (v0.5).** Six screens, pixel-exact to the iOS design v4.0, on the real API, installable:
   - Login, Profile switcher, Home, Fees, PaySheet, Receipt.
4. **ZIPs delivered:**
   - `VidyaOS_v0.5_Monorepo.zip`
   - `VidyaOS_v0.5_Backend.zip`
   - `VidyaOS_v0.5_Frontend_PWA.zip`
5. **`RUN_LOCAL.md`.** Local par chalane ki Hinglish guide, dono ZIPs me.

### B. Marketing videos

| File | Kya hai |
| --- | --- |
| `VidyaOS_UI_Walkthrough_Desktop_16x9.mp4` / `_Mobile_9x16.mp4` | Saare UI sections ka English walkthrough, real voice |
| `VidyaOS_UI_Walkthrough_Presenter_*` / `LivePresenter_*` | Presenter (aapki photo, lip-sync) wale versions |
| `VidyaOS_UI_Walkthrough_Mobile_9x16_v2_ImprovedLips.mp4` | Lips improve kiye hue |
| `VidyaOS_Short_Intro_30s_9x16.mp4` | 30 second ka short, presenter ke saath |
| `VidyaOS_Short_30s_Light_NoPresenter_9x16.mp4` | Light theme, bina character, music ke saath |
| `VidyaOS_Short_AI_Light_9x16.mp4`, `VidyaOS_Short_AI_USP_Light_9x16.mp4` | AI innovation aur USP sections |
| `VidyaOS_Short_Final_9x16.mp4` | Final short: logo, AI, USP, Ethersoftex contact page |
| `VidyaOS_Full_Intro_Desktop_16x9.mp4` / `_Mobile_9x16.mp4` | Full intro (11:22): branded, music, contact end page |

Contact details used in the videos:
- Phone: +91 91707 04141
- Offices: Varanasi · Deva Road, Lucknow
- Website: ethersoftex.org

### C. Final development plan

**Doc:** "VidyaOS — Final Development Plan (Rebuild)"

- 24 weeks, 6 phases. Pilot (2–3 schools) in week 16, general launch in week 24.
- Covers:
  - keep vs rebuild, architecture, scope per app;
  - roadmap diagram, team (~10 people), engineering standards;
  - risks and the first-2-weeks checklist.

### D. v1.0 rebuild — Phase 0–2 (abhi deliver hua)

**ZIP:** `VidyaOS_v1.0_Phase0-2_Source.zip`
**Preview:** `VidyaOS_v1.0_Screens_Preview.png`

**Backend (Fastify + TypeScript + PostgreSQL):**
- 92 API operations, with Swagger docs at `/api/docs`.
- Multi-school isolation by PostgreSQL RLS. The app DB role cannot bypass it. The audit log is append-only.
- **Login:**
  - Password, or mobile OTP.
  - OTP limits: 3 requests per 10 minutes, lock after 5 wrong attempts.
  - Refresh token rotates; reusing an old token signs the user out everywhere.
  - A parent who is in two schools chooses the school at login.
- **Roles:**
  - 21 permissions; 5 system roles plus custom roles.
  - Changes take effect immediately.
- **Settings:** 18 rules per school in one registry. Examples: late fee, grace days, edit window, gateway, brand colour, OTP length. The Settings screen is generated from it, so nothing is hardcoded.
- **Students:**
  - Search, filters, admission, edit.
  - A guardian automatically gets a parent login.
  - CSV import (every row is checked first) and CSV export.
- **Attendance:**
  - Roster with P / A / L / H.
  - Edit-window rule and holidays.
  - Offline marking with sync.
  - Push alert to the parent when a child is absent.
- **Fees:**
  - Fee heads, class-wise structure, invoice generation.
  - Counter payments, part payments, concessions, cancel.
  - Automatic overdue and late fee.
  - Gap-free invoice and receipt numbers, PDF receipt.
- **Online payment:** Razorpay adapter plus webhook, a test gateway for demos, signature check, no duplicate payments.
- **Circulars:**
  - Audience: everyone, parents, staff or selected classes.
  - Push and in-app notification, read receipts.
- **Notifications:** in-app inbox, Web Push (VAPID), fee reminders.
- **Dashboard and reports:**
  - Role-aware dashboard.
  - Reports: attendance, fee collection, defaulters (CSV).
  - Audit log screen.
- **Platform console (Ethersoftex):** all schools, one-step onboarding, suspend, change plan.
- **Background worker:** Postgres outbox, so Redis is not needed.

**Frontend (React PWA):**
- Laptop: enterprise UI with sidebar, tables, charts and modals.
- Mobile: a separate app-like UI with bottom tabs, cards, bottom sheets and a FAB.
- Parent app:
  - Child switcher, today's status, attendance calendar.
  - Fees and payment with a checkout sheet, receipts.
- Teacher: attendance in a few taps, which also works offline.
- **PWA:**
  - Manifest with any and maskable icons; 15 iOS splash screens; standalone mode; shortcuts.
  - Service worker: offline app, Background Sync, push.
  - "Update now" prompt.
  - An install card (Android, desktop) and Add to Home Screen steps (iPhone).
- Dark mode, with the brand colour taken from the school's settings.

**Demo data:**
- Varanasi school (~620 students) and Lucknow school (~100 students).
- About 140 days of attendance, invoices since April, about 6,000 payments, circulars.
- Dates are generated relative to today.

**Testing:**
- 55 API tests: pass.
- Browser tests: 14 scenarios on laptop and mobile, 26 pass.
  - 2 skipped: the offline-start test runs only on laptop, by design. The second was the payment test on mobile (fixed since; full fresh-data run not repeated).
- Every screen is checked on mobile for sideways scrolling.

**Deployment:**
- Dockerfile, docker-compose (Postgres + app + worker + Caddy with automatic HTTPS).
- nginx config, systemd unit, backup script.
- `backend/docs/DEPLOYMENT.md` and `backend/docs/ARCHITECTURE.md`.

**Plan se badlav:** Plan said NestJS, Kysely and Redis. v1.0 uses Fastify, plain SQL (postgres.js) and a Postgres job queue. The module structure is the same; the reasons are in `backend/docs/ARCHITECTURE.md`.

---

## 3. Kya bacha hai

### A. Live jaane se pehle (Phase 0–2 ke andar)

| # | Kaam | Kisko karna hai |
| --- | --- | --- |
| 1 | SMS provider (DLT-registered) ka webhook URL `.env` me daalna. Abhi demo me OTP screen par dikhta hai. | Ethersoftex + provider |
| 2 | Razorpay live keys aur webhook | Ethersoftex |
| 3 | Server, domain aur HTTPS (Docker Compose setup ready hai) | DevOps |
| 4 | Real schools ka data import (CSV template ready hai) | Product/BA + school |
| 5 | Pilot schools ke saath field test, khaaskar offline attendance | QA + pilot school |

### B. Phase 3 — teacher aur driver apps (plan: weeks 10–16)

**Ho gaya (29 Nov 2026):**

- Timetable: bell timings, class-wise week, teacher ka "My week", teacher clash rokna.
- Homework: teacher/admin dete hain, parent dekhta hai aur notification milta hai.
- Parent app me Timetable aur Homework screens.
- Leave: parent apply/cancel karta hai, class teacher ya principal approve/reject karte hain, notification jata hai, attendance roster par "On approved leave" dikhta hai.
- Exams aur marks: admin exam aur subjects banata hai, teacher marks bharta hai, publish ke baad parent dekhta hai. Grading: CBSE (default), custom table, ya sirf marks.
- Report card PDF: parent apne bachche ka, admin/class teacher poori section ka.
- Parent ↔ class teacher chat (principal/admin bhi dekh sakte hain).
- Staff HR: apni leave, approval, staff attendance.
- Owner/principal: dashboard par "Waiting for you" (leave approve/reject, unmarked attendance, unread messages, unpublished exams).
- PDF (receipt, report card) me Hindi text.
- Pickup QR: parent pass banata hai, staff code/QR check karke bachcha saunpta hai.
- Local run: `powershell -ExecutionPolicy Bypass -File .\\backend\\start-local.ps1` (alag local database).
- Tests: 103 API tests pass; browser suite 52 pass, 1 skip (bus test alag se dobara pass).
- Load test (50 ek saath, local machine, demo data): screens 1 second se kam; dashboard 30 second cache ke baad ~0.2 s.
- Security: `npm audit` (production) 0 vulnerabilities (react-router v7). Chat par 20 message/minute ki limit. Professional audit abhi nahi hua.
- Backup se restore ka drill local par sahi raha.
- Git repository ban gayi (branch `main`).
- Super Admin > Integrations: SMS, Razorpay, push aur AI ki keys (database me encrypted). AI: circular draft (Claude). Offline-start browser test sahi Chromium (`npx playwright install chromium`) ke saath pass hota hai.
- Live (Railway) database par migrations `006` se `013` lag gayi hain (29 Nov 2026), backup lene ke baad.

**Baaki:**

- Driver app: start/stop trip, live GPS, boarding check — ✅ web app (PWA) me ho gaya. Phone ki screen on aur app khuli rehni chahiye.
- Parent app: live bus tracking — ✅ ho gaya. Asli bus me phone se field test baaki. Bade rollout se pehle paid map tile service chahiye.

### C. Phase 4 — exams, comms, HR, AI (plan: weeks 15–21)

- Exams and report cards (marks, grades, PDF) — ✅ ho gaya.
- Inbox and chat (parent ↔ teacher) — ✅ ho gaya.
- Staff HR: attendance and leave — ✅ ho gaya (payroll baad me).
- Owner/principal app: KPIs and approvals — ✅ ho gaya.
- AI: circular draft aur "Ask Vidya" — ✅ ho gaya. Ask Vidya AI ko sirf class-wise totals aur sawal bhejta hai. Dono ka asli key se check baaki.

### D. Phase 5 — hardening aur launch (plan: weeks 21–24)

- Load and security tests, backup-restore drill.
- Play Store / App Store builds (Capacitor wrap).
- Reseller/franchise console, billing and usage metering.
- Monitoring (OpenTelemetry), error alerts.

### E. Purane design ke features jo abhi kisi phase me nahi hain (backlog)

- UPI Autopay (mandates), Apple Pay, passkeys / Face ID login.
- 80C tax receipt PDF, Wallet pass, join-by-QR.
- Hostel, canteen, library, payroll, LMS, health records, PTM booking.

### F. Plan ke open decisions (abhi tay karne hain)

- [ ] Store apps: Capacitor wrap (recommended) ya alag React Native app
- [ ] Hosting: AWS Mumbai (recommended) ya pilot ke liye sasta VPS
- [ ] SMS/WhatsApp provider aur AI provider
- [ ] 2–3 pilot schools aur unki go-live dates
- [ ] Pricing plans (per student per year / per module)

---

## 4. Files kahan hain

| Kya | File |
| --- | --- |
| v1.0 code (Phase 0–2) | `VidyaOS_v1.0_Phase0-2_Source.zip` |
| v1.0 screens preview | `VidyaOS_v1.0_Screens_Preview.png` |
| Run locally | `README.md` (ZIP ke andar) |
| Server par lagana | `backend/docs/DEPLOYMENT.md` (ZIP ke andar) |
| Architecture aur decisions | `backend/docs/ARCHITECTURE.md` (ZIP ke andar) |
| API list | `backend/docs/API.md`, `backend/docs/openapi.json` |
| Rebuild plan | "VidyaOS — Final Development Plan (Rebuild)" doc |
| Purana v0.5 | v0.5 ZIPs (pehle deliver kiye the) |
| Videos | `VidyaOS_*.mp4` (upar section 2B) |

**Next step:** Phase 3 shuru karna. Uska pehla kaam timetable, homework aur teacher-app screens hain.
