# VidyaOS product inspection

30 November 2026. Based on the app running on this computer with demo data, and the code.

## Update after the fixes (same day)

The findings below describe the product **before** these changes.

| Finding | Now |
|---|---|
| B1 website not in the server setup | Added to Docker, Caddy and nginx. **Not tried on a server.** |
| B2 legal pages have blanks | Open: needs the owner's values and a lawyer |
| B3 no prices | Open: owner decides |
| B4 no year-end promotion | Built, with undo and class history |
| B5 code on one computer only | Open |
| B6 live database behind, providers untried | Open; the live database is now behind from migration 014 to 029 |

Also added since: accounting reports for school and platform, tighter limits on what teachers see, parent SMS (needs DLT templates), per-student fees and concessions, family collection, transfer and other certificates, identity and admit cards, approvals, cash closing, class teacher tools and substitute teachers.

Not rechecked: the other findings below.

## Verdict

The product itself is broad and mostly sound. **It is not ready to sell yet**, and the main reasons are around it rather than in it: the website is missing from the server setup, the legal pages are unfinished, no prices are set, there is no year-end student promotion, and the code exists on one computer only.

## How this was checked

| Check | Done |
|---|---|
| Public website | 16 pages at desktop and phone width, links from 3 pages, existing SEO audit (190 pages) |
| App | 51 screens signed in as school admin, teacher, parent and platform admin |
| Access control | Every GET address (104) tried as nobody, parent, teacher, driver, school admin |
| Dependencies | `npm audit` for backend and frontend |
| Code, deployment files, earlier audit documents | Read where a finding needed it |

**Not checked:** real payment, SMS, email, storage or AI services; a live server; load with many schools; a penetration test; screen-reader use; the registration and demo forms were opened, not submitted.

## What the product is

A multi-school SaaS by Ethersoftex for Indian schools: a public website, one installable web app, and an API with a background worker. Each school's data is separated inside the database.

| Who | What they do |
|---|---|
| School owner or admin | Students, fees, accounts, staff, settings, plan |
| Accountant, principal, teacher, driver | Their own part, controlled by roles |
| Parent | Own children: fees, attendance, results, messages, bus, pickup pass |
| Ethersoftex (platform) | Schools, plans, revenue and GST, integrations, health |

Money flows two ways: schools pay Ethersoftex per student per year; parents pay fees into the school's own gateway account.

## Findings

### Launch blockers

| # | Finding | Evidence | What to do |
|---|---|---|---|
| B1 | **The public website is not in the server setup.** Docker, nginx and systemd run only the API and the app. The website works on this computer because the local preview forwards to it. A deploy today would publish no website and no SEO pages. | `backend/Dockerfile` builds `-w app` only; `deploy/docker-compose.yml` has no website service; `Caddyfile` sends everything to `app:4000` | Add a website service and path routing, then test on a staging server |
| B2 | **Privacy and terms are published with blanks:** company address, grievance officer, privacy email, retention period, refund policy, liability limit, notice period, jurisdiction. Both call themselves templates. | `/privacy`, `/terms` | Owner decides the values; a lawyer reviews |
| B3 | **No price is set.** Standard and Premium show "Contact us", so no school can buy online. The page still says "Pay yearly and get two months free". | `/pricing` | Set prices under Plans & sales |
| B4 | **No year-end promotion.** There is no way to move a class to the next one in bulk, or to keep which class a student was in last year. A school with 600 students would edit them one by one each April. | `students` holds only the current class; no promote or bulk-move address | Build promotion with a preview, undo and class history |
| B5 | **The code has no copy elsewhere.** No remote repository; automatic checks are written but off. | `git remote` is empty; `deploy/github-actions.yml` | Push to a private repository and switch checks on |
| B6 | **Live database is behind** (migrations 014–025 not applied) and no external provider has been tried with real keys. | Earlier work log | Back up, check, migrate; test each provider |

### Product and business

- **Premium sells something every plan already has:** "School colours on apps and receipts". The brand colour setting has no plan limit.
- **The website is behind the product:** it does not mention accounts, expenses or the new reports, and says payments go through Razorpay although Cashfree works too.
- **"Works offline" is broader than the product:** only attendance marking works offline (the About page says so correctly).
- **Missing for many Indian schools:** admission enquiries, transfer and other certificates, ID cards, payroll, library, hostel, WhatsApp messages. Not all are needed; choose from what target schools ask for.
- **No proof yet:** no customer reviews, case study or real screenshots from a school. Do not invent them.
- **No in-product support request** from a school to the platform.

### Experience

- School admin has about 25 menu items; Accounts sits below the fold. Payments, Reports and Accounts overlap, as do the platform's Usage & billing, Revenue & GST and Plans & sales.
- Parent home on a phone: the middle menu button covers a tile's label.
- Phone home page of the website: the bottom bar covers the quick links on first view.
- Pricing page leaves a large empty band between the heading and the plans.
- App screens seen were in English; Hindi appears in PDFs and AI drafts.
- A new school's first-day setup was not walked through; check whether it needs a checklist.
- Good: the dashboard leads with what is waiting; the parent home shows dues and a pay button first; no screen overflowed sideways at phone width.

### Architecture

- Sound: one API with clear modules, row-level security, a job queue, encrypted provider keys, money kept in paise.
- Business rules and SQL still sit inside route files; many database rows are typed `any`.
- Account lock and some limits are counted per server, so a second server weakens them.
- Windows-only local start script.

### Security

- Access probe: signed-out callers reached only the two public addresses; parent and driver reached nothing of staff or platform beyond the school logo and a blank import template; no server errors. This covers reading only, not writing.
- App pages send a content security policy and HSTS. Website pages locally send a weaker policy (no script rule).
- Backend: no known dependency advisories. Frontend: 2 (1 high), in the PostCSS bundled with Next.js and used at build time; the fix is a major Next.js upgrade.
- **Student data cannot be deleted** when a school leaves. These are children's records; the DPDP Act applies. Needs a retention rule from the owner.
- The demo and contact pages load Google Maps, which the privacy page's cookie section does not mention.
- No independent security review has been done.

### Quality

- Last full runs: 198 API tests pass; 68 browser tests passed and 2 failed, which passed when run again. The cause of those two was not found.
- **Found and fixed during this inspection:** the Payments screen with its default date filter took **32 seconds** (0.36 s after the fix, commit `ecee533`). The accounting change made earlier today caused it. All tests had passed, because test data is small. Add timing checks on realistic data.
- Attendance report for April to November took 1.3 s for one school of 619 students: fine now, worth watching.
- No load test; backup restore not rehearsed on a server.

### Search (SEO and AI answers)

- 190 pages, 39 indexable, 151 deliberately not indexed. Audit: 0 errors, 5 warnings.
- Warnings: the Lucknow, Varanasi and Uttar Pradesh pages are 78–87% the same as each other; `/apps` and `/demo` are very thin.
- Median 291 words per indexable page, which is light for competing on "school management software".
- Structured data, sitemaps and `llms.txt` are in place. No Hindi pages.
- None of this can rank until B1 is solved and a domain is live. No search or visitor data exists yet.

### Old documents

`TECHNICAL_DEBT.md` and `SECURITY_AUDIT.md` still list things since done (lint, email reset, tax invoices, refund records). Update them before showing them to anyone.

## Suggested order

| Step | Work | Needs from the owner |
|---|---|---|
| 1 | Push code to a private repository, switch on checks | Repository |
| 2 | Website in the deployment; staging server | Domain, hosting |
| 3 | Legal pages, prices, plan wording | Company details, prices, refund and retention rules, lawyer |
| 4 | Year-end promotion with class history | How their schools promote and hold back students |
| 5 | Real-key tests of payment, SMS and email; live migration | Keys, permission |
| 6 | Data deletion, support requests, menu tidy-up, website refresh | Retention rule |
| 7 | Pilot with 2 or 3 schools, then build only what they ask for | Pilot schools |
| 8 | Load test, security review, deeper SEO content | Budget |
