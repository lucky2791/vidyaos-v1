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

Add an entry for each change: what changed, why, migration steps, and how it was verified.
