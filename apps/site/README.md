# VidyaOS website

The public marketing website. Next.js 15, TypeScript, Tailwind.

```bash
npm install                      # from the project root
npm run dev -w apps/site         # http://localhost:3000
npm run build -w apps/site && npm run start -w apps/site
```

Copy `.env.example` to `.env.local` and fill it in.

## Editing

- **Words, features, FAQ, contact:** `content/site.ts`. Pages, structured data and `/llms.txt` all read from it.
- **Prices and plans:** not in this project. Sign in to the app as platform admin and open **Plans & sales**. The website refreshes within a minute.
- **Screenshots:** replace the files in `public/screens/` (`admin-dashboard.png` 1440×900, `teacher-app.png` and `parent-app.png` 390×844).
- **Logo:** replace `public/logo-vidyaos.png`.

## Deploying

- **Vercel:** project root `apps/site`, set the variables from `.env.example`.
- **Any Node server:** `npm run build -w apps/site && npm run start -w apps/site` behind HTTPS.
- **Static files:** `STATIC_EXPORT=1 npm run build -w apps/site` writes `apps/site/out`. Prices are then fixed at build time, and the demo form needs `NEXT_PUBLIC_FORM_URL` pointing to a server that accepts it.

## Before going live

- Replace every `[...]` placeholder in the privacy and terms pages and have a lawyer review them.
- Set `RESEND_API_KEY` and `LEAD_TO_EMAIL`, then send yourself a test demo request.
- Check the office addresses and map pins in `content/site.ts`.

## Not built yet

Hindi pages, state/city/board/solution landing pages, the blog, Markdown copies of pages, public JSON endpoints, the OpenAPI file for the form, and the website assistant.
