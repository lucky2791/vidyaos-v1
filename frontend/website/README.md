# VidyaOS website

The public marketing website. Next.js 15, TypeScript, Tailwind.

```bash
npm install                      # from the project root
npm run dev -w frontend/website         # http://localhost:3000
npm run build -w frontend/website && npm run start -w frontend/website
```

Copy `.env.example` to `.env.local` and fill it in.

## Editing

- **Words, features, FAQ, contact:** `content/site.ts`. Pages, structured data and `/llms.txt` all read from it.
- **Prices and plans:** not in this project. Sign in to the app as platform admin and open **Plans & sales**. The website refreshes within a minute.
- **Screenshots:** replace the files in `public/screens/` (`admin-dashboard.png` 1440×900, `teacher-app.png` and `parent-app.png` 390×844).
- **Logo:** replace `public/logo-vidyaos.png`.

## SEO pages and articles

- **A city:** add its name to `CITY_LIST` in `content/seo.ts` under its state. To let search engines index it, add a line to `NOTES` with something true and specific about serving that city. Pages without a note are `noindex` and left out of the sitemap, because many near-identical pages can get the whole site demoted. `INDEX_ALL_CITIES = true` overrides this.
- **A state, board or solution:** edit `STATES`, `BOARDS` or `SOLUTIONS` in `content/seo.ts`.
- **An article:** add a Markdown file to `content/posts` with `title`, `category`, `date` and `description` between `---` lines. The file name becomes its address.
- The build fails if a page lacks a title, description or canonical address, repeats another page's, or has unreadable structured data.
- After going live, submit `https://your-domain/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
- Local search: create a Google Business Profile for both offices and keep the name, address and phone identical everywhere (also on Justdial and IndiaMART).

## Deploying

- **Vercel:** project root `frontend/website`, set the variables from `.env.example`.
- **Any Node server:** `npm run build -w frontend/website && npm run start -w frontend/website` behind HTTPS.
- **Static files:** `STATIC_EXPORT=1 npm run build -w frontend/website` writes `frontend/website/out`. Prices are then fixed at build time, and the demo form needs `NEXT_PUBLIC_FORM_URL` pointing to a server that accepts it.

## Before going live

- Replace every `[...]` placeholder in the privacy and terms pages and have a lawyer review them.
- Set `RESEND_API_KEY` and `LEAD_TO_EMAIL`, then send yourself a test demo request.
- Check the office addresses and map pins in `content/site.ts`.

## Not built yet

Hindi pages, Markdown copies of pages, public JSON endpoints, the OpenAPI file for the form, and the website assistant.
