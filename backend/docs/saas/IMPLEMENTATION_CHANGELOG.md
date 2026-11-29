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

Add an entry for each change: what changed, why, migration steps, and how it was verified.
