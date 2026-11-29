# Search and AI visibility: audit, plan and upkeep

Last reviewed 30 Nov 2026. The site is **not yet live on its own domain**, so there is no traffic, ranking or indexing data. Nothing here is a forecast.

## Audit result

Measured by `scripts/seo-audit.mjs` and `scripts/perf-report.mjs` on a local production build.

| Measure | Before | After |
| --- | ---: | ---: |
| Pages built | 190 | 190 |
| Offered to search engines | 81 | 39 |
| Errors | 0 | 0 |
| Warnings | 72 | 5 |
| Home page, largest paint (lab) | 3.6 s | 2.9 s |
| Lucknow page, layout shift (lab) | 0.29 | 0.03 |

Fewer indexed pages is deliberate. State pages read 77–80% the same, which search engines treat as doorway pages.

### Done

- State pages are indexed only when they have a true note of their own (today: Uttar Pradesh). Cities likewise (Varanasi, Lucknow).
- Category listings, privacy and terms are `noindex` (privacy and terms still hold placeholders).
- One connected set of structured data: company (with CIN and contact), website, software, offices only on About and Demo, breadcrumbs, FAQ, articles.
- Sharing image, favicon, shorter titles and descriptions, heading order.
- Real text added to About, Apps, Demo, Solutions, Boards, Security and Places.
- `llms.txt` and `llms-full.txt` for AI assistants; robots rules name the main AI crawlers.
- Click events for call, WhatsApp, register and demo; `generate_lead` on the form (sent only when analytics is configured).
- Demo requests are saved and shown in the platform console with their source.
- Font preloaded with a matched fallback; the main heading no longer animates in.

### Left

- Uttar Pradesh, Lucknow and Varanasi still read much alike. They need real local content: schools served (with permission), photos of the office, local training dates.
- Home page largest paint is still over 2.5 s on the test bench.
- No Hindi pages. A machine translation would harm more than help; they need a Hindi writer.
- No customer reviews, case studies or named authors: add only real ones. They matter most for trust signals.

## Keyword clusters and topical map

Built from what the product does. **No search volumes are given**: check them in Search Console or a keyword tool after launch and reorder by evidence.

| Cluster (main page) | Searches it should answer | Supporting content |
| --- | --- | --- |
| School management software (`/`, `/features`) | school management software, school ERP India, school software price | `/pricing`, `/security`, `/solutions` |
| Fees (`/solutions/fee-management`) | school fee management software, online school fee payment, fee receipt format | guides on UPI payment, reducing defaulters |
| Attendance (`/solutions/attendance-app`) | student attendance app, offline attendance app, absence SMS to parents | guides on offline attendance, paper registers |
| Parents (`/solutions/parent-app`, `/apps`) | school parent app, school app for parents Android | guides on installing, circulars that get read |
| Boards (`/boards/*`) | school software for CBSE / ICSE / UP Board / state board | grading and report card questions |
| Transport and safety | school bus tracking app, pickup safety | guide on bus safety records |
| Compliance | school data protection India, DPDP for schools | DPDP guide, security page |
| Local (`/school-management-software/*`) | school software in Lucknow / Varanasi / Uttar Pradesh | office and contact details |

## Entities

```
Ethersoftex Pvt Ltd (CIN U74120UP2015PTC068344, since 2015; offices Varanasi, Lucknow)
  └─ makes ─► VidyaOS (school management software, installable web app)
                ├─ for ─► schools in India (CBSE, ICSE, state boards)
                ├─ used by ─► administrators, teachers, parents, drivers
                ├─ does ─► attendance, fees, circulars, homework, exams, bus tracking
                └─ pays through ─► Razorpay
```

Keep these names spelled the same everywhere: site, Google Business Profile, LinkedIn, directories.

## Content plan

One useful article every two weeks, from questions schools actually ask in demos. Ideas, in order: setting up late-fee rules; marking attendance in the first week; moving from Excel fee sheets; what to ask any school software vendor; how a parent resets a password. Each answers its question in the first paragraph, uses question headings, and links to one solution page.

## Launch checklist (needs the owner)

1. Put the site on its domain over HTTPS; set `NEXT_PUBLIC_SITE_URL` to it before building.
2. Fill the placeholders in privacy and terms, have them reviewed, then remove their `noindex`.
3. Google Search Console and Bing Webmaster Tools: verify (`NEXT_PUBLIC_GSC_VERIFICATION`, `NEXT_PUBLIC_BING_VERIFICATION`), submit `/sitemap.xml`.
4. Google Analytics: set `NEXT_PUBLIC_GA_ID`; mark `generate_lead` as a conversion; add a cookie notice.
5. Google Business Profile for both offices.
6. Set `RESEND_API_KEY` and `LEAD_TO_EMAIL` to be emailed about new enquiries.

## Upkeep

```bash
# against a running site; writes seo-audit.md/json and perf.md/json
npm run seo:audit -- https://your-domain --out /path/to/reports
npm run seo:perf  -- https://your-domain --out /path/to/reports
```

- Point `SEO_REPORT_DIR` (backend) at that folder: results show under **Website** in the platform console.
- `backend/start-local.ps1` runs both after starting. On a server, run them weekly from cron; the audit exits with an error code when something breaks.
- The build itself fails on a missing or repeated title, description or canonical (`scripts/check-seo.mjs`).
- Indexing and search traffic are watched in Search Console and Bing Webmaster Tools. They are not connected into the console.
