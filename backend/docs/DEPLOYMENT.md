# Deploying VidyaOS

VidyaOS needs four things in production:

- PostgreSQL;
- one Node process for the API, which also serves the PWA;
- one Node process for the background worker;
- **HTTPS**.

HTTPS is mandatory: browsers only install PWAs, run service workers and deliver push notifications over HTTPS.

There are two supported ways to deploy:

- **A. Docker Compose** (recommended): Postgres, the app, the worker and Caddy, with automatic TLS.
- **B. Plain VPS**: Node + Postgres + nginx + systemd.

Hosting in an Indian region (for example AWS Mumbai `ap-south-1`) keeps student data in India, in line with DPDP expectations.

---

## A. Docker Compose (any Linux server with Docker)

1. Point a DNS **A record** (for example `app.yourschool.in`) to the server's IP. Open ports 80 and 443.
2. Get the code onto the server and create the environment file:

   ```bash
   cp backend/deploy/.env.production.example backend/deploy/.env
   nano backend/deploy/.env
   ```

   Set these values:
   - `DOMAIN`
   - the two DB passwords
   - `JWT_SECRET`
   - the VAPID keys
   - SMS and Razorpay keys

3. Start everything:

   ```bash
   docker compose -f backend/deploy/docker-compose.yml --env-file backend/deploy/.env up -d --build
   ```

   The app container applies database migrations on every start; this is safe to repeat. Caddy obtains the TLS certificate automatically.
4. Create your first school. Choose one of these:
   - **Demo data** (for a sales demo server):

     ```bash
     docker compose -f backend/deploy/docker-compose.yml exec -e ALLOW_REMOTE_DATA_LOSS=yes app node dist/scripts/seed.js
     ```

   - **Real onboarding:** create the platform admin once:

     ```bash
     docker compose -f backend/deploy/docker-compose.yml exec db psql -U vidya_owner vidyaos -c \
       "insert into users (name, email, password_hash, is_platform_admin) values ('Ethersoftex Admin','admin@ethersoftex.org', crypt('ChangeMe@123', gen_salt('bf', 10)), true);"
     ```

     Then sign in at `https://DOMAIN` and use **Onboard school**.
5. Check that it works:
   - Open `https://DOMAIN/api/health`.
   - Open `https://DOMAIN` on a phone and choose **Install** or **Add to Home Screen**.

**Updates:** run `git pull`, then the same `docker compose ... up -d --build` command. Open apps then show an **"Update now"** banner. They never reload in the middle of a task.

## B. Plain VPS (Ubuntu 22.04/24.04)

```bash
# Node 22 + Postgres 16 + nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs postgresql nginx certbot python3-certbot-nginx

sudo -u postgres psql -c "create role vidya_owner login password 'STRONG1' createdb createrole;"
sudo -u postgres psql -c "create database vidyaos owner vidya_owner;"

sudo useradd -r -m -d /opt/vidyaos vidyaos
sudo -u vidyaos git clone <repo> /opt/vidyaos && cd /opt/vidyaos
sudo -u vidyaos sh -c 'cd backend && npm ci && npm run build'
sudo -u vidyaos sh -c 'cd frontend && npm ci && VITE_DEMO_MODE=false npm run build'

sudo -u vidyaos cp backend/.env.example backend/.env
```

Then edit `backend/.env` with these values:

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Owner connection URL |
| `DATABASE_URL_APP` | App connection URL |
| `APP_DB_PASSWORD` | Password for the app role |
| `JWT_SECRET` | Long random string |
| `OTP_DEV_ECHO` | `false` |
| `RUN_WORKER_IN_PROCESS` | `true` |
| `SERVE_WEB_DIST` | `/opt/vidyaos/frontend/app/dist` |
| `PUBLIC_APP_URL` / `CORS_ORIGINS` | `https://your-domain` |
| VAPID, SMS and Razorpay keys | Your keys |

Install the service, configure nginx and get a TLS certificate:

```bash
sudo cp backend/deploy/vidyaos.service /etc/systemd/system/ && sudo systemctl enable --now vidyaos
sudo cp backend/deploy/nginx.conf /etc/nginx/sites-available/vidyaos && sudo ln -s /etc/nginx/sites-available/vidyaos /etc/nginx/sites-enabled/
sudo certbot --nginx -d app.yourschool.in && sudo systemctl reload nginx
```

With `RUN_WORKER_IN_PROCESS=true`, one process does everything. When you run the API on several servers, set it to `false` and run `node dist/worker.js` once, as its own service.

---

## Configuration reference

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Owner connection. Used for migrations and seeds; owns the tables. |
| `DATABASE_URL_APP` | App connection as `vidya_app`. Row-level security applies to it. |
| `APP_DB_PASSWORD` | Password the migrate step gives `vidya_app` when it creates the role |
| `JWT_SECRET`, `JWT_ACCESS_TTL` | Access-token signing key (≥ 32 chars) and lifetime (default `15m`) |
| `PUBLIC_APP_URL`, `CORS_ORIGINS` | Public URL, and allowed browser origins (comma separated) |
| `SERVE_WEB_DIST` | Path of the built PWA, so the API serves it on the same origin |
| `OTP_DEV_ECHO` | `true` returns the OTP in the API response. **Development only.** |
| `SMS_PROVIDER`, `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | `log`, or `webhook`: POSTs `{to, message, template, vars}` to your DLT-registered SMS provider or bridge |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push keys. Generate with `npm run vapid` (in `backend/`). |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Live payments. Webhook URL: `https://DOMAIN/api/payments/webhook/razorpay`, event `payment.captured`. |
| `MOCK_GATEWAY_SECRET` | Signing key for the test gateway |
| `TRUST_PROXY` | Which proxy may pass on the caller's address. Default `loopback` (proxy on the same server). Docker with Caddy: `loopback,uniquelocal`. A hosting platform with one proxy in front: `1`. If this is wrong, either all users share one sign-in limit or callers can fake their address. |
| `BASE_DOMAIN` | Domain under which schools get their own address (`<name>.BASE_DOMAIN`). Needs a wildcard DNS record and certificates; `deploy/Caddyfile` issues them on demand. Not tried on a real server. |
| `API_DOCS` | `true` shows `/api/docs` on a production server (default hidden). |
| `SUBSCRIPTION_GRACE_DAYS` | Days of full use after a school's plan ends (default 15); then read-only. |
| `REQUIRE_PLATFORM_2FA` | `true`: platform admins must switch on two-step sign-in (under My account) before using the console. Recommended in production. |
| `FEE_TEST_PAYMENTS` | Test gateway for school fees. Ignored in production. |
| `ALLOW_REMOTE_DATA_LOSS` | `yes` allows `db:reset` and the demo seed on a database that is not on this computer. Never set it for real data. |
| `AUTH_RATE_LIMIT_PER_MIN`, `API_RATE_LIMIT_PER_MIN` | Per-IP limits (defaults 10 and 600) |
| `RUN_WORKER_IN_PROCESS`, `WORKER_POLL_MS` | Run the job worker inside the API process, and its poll interval |
| `VITE_DEMO_MODE` (build time) | `false` hides the demo-accounts panel on the login screen |
| `BACKUP_DIR` | Folder where backups are written. The platform's **System health** screen shows the newest file in it. |
| `VITE_MAP_TILE_URL` (build time) | Map tile URL for bus tracking, for example `https://tiles.example.com/{z}/{x}/{y}.png`. Empty uses OpenStreetMap's own servers, which are for light use only. |

School-level behaviour lives in **Settings** inside the app (per school), not in env. Examples: late fees, grace days, gateway choice, edit window, brand colour.

## Going live with payments (Razorpay)

**School fees** go to each school's own account. For every school:

1. The school admin opens **Settings → Online payments** and saves the Key ID, Key secret and a webhook secret.
2. In that school's Razorpay dashboard, add the webhook address shown on the same screen, event `payment.captured`, with the same secret.

**Public website:** `docker compose` now also builds and runs the website (`deploy/website.Dockerfile`), and Caddy sends its addresses to it. Set `DOMAIN` before building: it is written into the pages and sitemaps. Without Docker, run `npm run build -w website` with `NEXT_PUBLIC_SITE_URL` set and `next start` on port 3000 (see `deploy/nginx.conf`). This setup has not yet been tried on a real server.

**VidyaOS plan payments** (website signup and renewals) go to your account: under **Integrations** choose Razorpay or Cashfree, enter its keys, and add the webhook `https://DOMAIN/api/payments/webhook/razorpay` (or `/cashfree`).

**Cashfree:** keep the mode on Test until the live keys are in; the account screen of a school shows its own webhook address. Cashfree signs webhooks with the secret key, so no separate webhook secret is needed.

Every payment signature is verified on the server, and the webhook records a payment even if the app closes. Duplicates are ignored. `SECRETS_KEY` encrypts the saved keys.

## School buses

- Create each driver under **Staff & roles** with the **Driver** role, then add routes, stops and students under **School buses**.
- The driver uses the web app on their phone. Location is sent only while a trip is running **and the app is open with the screen on**; a locked phone stops sending. Keep the phone charging in the bus.
- Location needs HTTPS and the header `Permissions-Policy: geolocation=(self)` (set in `backend/deploy/Caddyfile`).
- Only the latest position of a running trip is stored, and it is removed when the trip ends.
- Parents' phones load map images from the tile server, which therefore sees which map area they look at.

## Backups & monitoring

- **Backups:** add this to cron:

  ```
  30 1 * * * /opt/vidyaos/backend/deploy/backup.sh
  ```

  It writes a nightly `pg_dump`, keeps 14 days, and works with both Docker and plain installs. Copy the backup folder off-server, for example to S3. **Test a restore every month:**

  ```
  createdb vidyaos_restore_test
  pg_restore -d vidyaos_restore_test --exit-on-error file.dump
  ```

  On a **new server**, create the role the app uses before restoring, because a database dump does not contain roles: `create role vidya_app login password '…';`

  After restoring, compare row counts (students, payments, sum of payment amounts) with the live database, and check that `vidya_app` sees no students until a school is set. A drill on 29 Nov 2026 with demo data matched on both.

- **Integration keys:** SMS, Razorpay, push and AI keys can be entered by the platform admin on the **Integrations** screen. They are stored in the database, secrets encrypted with `SECRETS_KEY` (or `JWT_SECRET` if that is empty). Set a separate `SECRETS_KEY` before saving keys, and keep a copy of it: a restored backup needs the same value to read them. A saved key overrides the same environment variable.
- **Health:** `GET /api/health` checks the database. Docker's `HEALTHCHECK` uses it too.
- **Logs:** structured JSON (pino) on stdout. Authorization and cookie headers are redacted.
- **Failed jobs:** run `select kind, last_error, attempts from outbox where status = 'failed';`.

## Security checklist

- [ ] `OTP_DEV_ECHO=false`, `VITE_DEMO_MODE=false`, and demo seed **not** loaded on a real school server
- [ ] Long random `JWT_SECRET`, DB passwords and `MOCK_GATEWAY_SECRET`
- [ ] Postgres not exposed to the internet (the compose file keeps it on the internal network)
- [ ] HTTPS only (Caddy and nginx configs redirect and send HSTS)
- [ ] Nightly backups copied off-server; restore tested
- [ ] SMS templates registered on DLT before enabling the `webhook` SMS provider
