// Crawls a running website and reports what search engines and AI crawlers will find.
//
//   node scripts/seo-audit.mjs [base-url] [--out report-folder]
//
// Checks the sitemaps, every page in them, every internal link, titles, descriptions,
// canonicals, headings, structured data, images, near-duplicate text and orphan pages.
// Exits with 1 when there is an error, so a build or scheduled job notices.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? args.splice(outAt, 2)[1] : 'seo-report';
const BASE = (args[0] || process.env.SEO_AUDIT_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
/** Addresses served by the app on the same domain: they are not website pages. */
const APP_PATHS = /^\/(login|register|home)(\/|\?|$)/;

const get = async (url) => {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    return { status: res.status, headers: res.headers, body: await res.text() };
  } catch (err) {
    return { status: 0, headers: new Headers(), body: '', error: String(err.message ?? err) };
  }
};
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'");
const first = (html, re) => { const m = re.exec(html); return m ? decode(m[1]).trim() : null; };
const all = (html, re) => [...html.matchAll(re)].map((m) => m[1]);
/** Path of a link on this site (also when written with the public address), else null. */
function internal(href, site) {
  if (!href || /^(mailto:|tel:|javascript:|data:)/i.test(href) || href.startsWith('#')) return null;
  try {
    const u = new URL(decode(href), BASE);
    if (![new URL(BASE).host, site].includes(u.host)) return null;
    return u.pathname.replace(/\/$/, '') || '/';
  } catch { return null; }
}
const visibleText = (html) => decode((/<main[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? html)
  .replace(/<(script|style|svg|nav|form)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const issues = [];
const report = (severity, page, rule, detail = '') => issues.push({ severity, page, rule, detail });

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}

// ── Sitemaps and robots ───────────────────────────────────────────────────────
const robots = await get(`${BASE}/robots.txt`);
if (robots.status !== 200) report('error', '/robots.txt', 'robots.txt is not available', `status ${robots.status}`);
else if (!/Sitemap:\s*http/i.test(robots.body)) report('error', '/robots.txt', 'robots.txt names no sitemap');

const index = await get(`${BASE}/sitemap.xml`);
if (index.status !== 200) report('error', '/sitemap.xml', 'sitemap is not available', `status ${index.status}`);
const locs = (xml) => all(xml, /<loc>([^<]+)<\/loc>/g).map(decode);
const children = /<sitemapindex/.test(index.body) ? locs(index.body) : [];
const listed = [];
let site = new URL(BASE).host;
for (const child of children.length ? children : [`${BASE}/sitemap.xml`]) {
  const u = new URL(child);
  site = u.host;
  const res = await get(`${BASE}${u.pathname}`);
  if (res.status !== 200) { report('error', u.pathname, 'sitemap file is not available', `status ${res.status}`); continue; }
  const urls = locs(res.body);
  if (!urls.length) report('warning', u.pathname, 'sitemap file is empty');
  listed.push(...urls.map((x) => new URL(x).pathname.replace(/\/$/, '') || '/'));
}
const duplicates = listed.filter((p, i) => listed.indexOf(p) !== i);
for (const p of new Set(duplicates)) report('error', p, 'listed twice in the sitemaps');
const sitemap = new Set(listed);

// ── Pages: start from the sitemaps, follow every internal link ───────────────
const pages = new Map();
const links = new Map(); // target -> Set of pages that link to it
const queue = new Set(['/', ...sitemap]);

async function visit(p) {
  const res = await get(`${BASE}${p}`);
  const page = { path: p, status: res.status, inSitemap: sitemap.has(p) };
  pages.set(p, page);
  const type = res.headers.get('content-type') ?? '';
  if (res.status !== 200 || !type.includes('text/html')) return;
  const html = res.body;
  const noindex = /<meta name="robots" content="[^"]*noindex/.test(html);
  const jsonld = [];
  for (const raw of all(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { jsonld.push(...[JSON.parse(raw)].flat()); } catch { report('error', p, 'structured data cannot be read'); }
  }
  const text = visibleText(html);
  Object.assign(page, {
    html: true, noindex,
    title: first(html, /<title>([^<]*)<\/title>/),
    description: first(html, /<meta name="description" content="([^"]*)"/),
    canonical: first(html, /<link rel="canonical" href="([^"]*)"/),
    h1: all(html, /<h1[^>]*>([\s\S]*?)<\/h1>/g).length,
    lang: first(html, /<html[^>]*\blang="([^"]*)"/),
    ogImage: first(html, /<meta property="og:image" content="([^"]*)"/),
    schema: jsonld.map((d) => d['@type']),
    words: text.split(' ').length,
    text,
    bytes: Buffer.byteLength(html),
    imagesWithoutAlt: all(html, /<img\b([^>]*)>/g).filter((a) => !/\balt=/.test(a)).length,
    levels: all(html, /<h([1-6])[\s>]/g).map(Number),
  });
  for (const href of all(html, /<a\b[^>]*\bhref="([^"]*)"/g)) {
    const to = internal(href, site);
    if (!to || APP_PATHS.test(to) || to === p) continue;
    if (!links.has(to)) links.set(to, new Set());
    links.get(to).add(p);
    if (!queue.has(to)) { queue.add(to); await visit(to); }
  }
}
await pool([...queue], 8, visit);

// ── Rules ────────────────────────────────────────────────────────────────────
const html = [...pages.values()].filter((x) => x.html);
const indexable = html.filter((x) => !x.noindex);

for (const [p, page] of pages) {
  const from = [...(links.get(p) ?? [])].slice(0, 3).join(', ');
  if (page.status === 0 || page.status >= 400) report('error', p, 'broken link or page', `status ${page.status}${from ? `, linked from ${from}` : ''}`);
  else if (page.status >= 300 && (sitemap.has(p) || from)) report('warning', p, 'link or sitemap entry that redirects', `status ${page.status}`);
}
for (const page of html) {
  const p = page.path;
  if (!page.title) report('error', p, 'no title');
  else if (page.title.length > 65) report('warning', p, 'title longer than 65 characters', `${page.title.length}`);
  if (!page.description) report('error', p, 'no description');
  else if (page.description.length > 165) report('warning', p, 'description longer than 165 characters', `${page.description.length}`);
  else if (page.description.length < 70) report('warning', p, 'description shorter than 70 characters', `${page.description.length}`);
  if (page.h1 !== 1) report('error', p, 'page needs exactly one h1', `has ${page.h1}`);
  if (page.levels.some((l, i) => i && l - page.levels[i - 1] > 1)) report('warning', p, 'heading level skipped', page.levels.join(''));
  if (!page.lang) report('error', p, 'no language on the html element');
  if (page.imagesWithoutAlt) report('error', p, 'image without alt text', `${page.imagesWithoutAlt}`);
  if (page.noindex && sitemap.has(p)) report('error', p, 'noindex page is listed in the sitemap');
}
for (const page of indexable) {
  const p = page.path;
  if (!page.canonical) report('error', p, 'no canonical address');
  else if ((new URL(page.canonical).pathname.replace(/\/$/, '') || '/') !== p) report('warning', p, 'canonical points elsewhere', page.canonical);
  if (!page.ogImage) report('warning', p, 'no sharing image');
  if (!sitemap.has(p)) report('warning', p, 'indexable page missing from the sitemaps');
  if (p !== '/' && !links.get(p)?.size) report('error', p, 'orphan page: no internal link leads here');
  if (p !== '/' && p.split('/').length > 2 && !page.schema.includes('BreadcrumbList')) report('warning', p, 'no breadcrumb structured data');
  if (page.words < 200) report('warning', p, 'very little text', `${page.words} words`);
}
for (const key of ['title', 'description']) {
  const seen = new Map();
  for (const page of indexable) {
    if (!page[key]) continue;
    if (seen.has(page[key])) report('error', page.path, `same ${key} as another page`, seen.get(page[key]));
    else seen.set(page[key], page.path);
  }
}

// Near-duplicate text: share of five-word runs two indexable pages have in common.
const shingles = indexable.map((page) => {
  const w = page.text.toLowerCase().split(' ');
  return new Set(w.slice(0, -4).map((_, i) => w.slice(i, i + 5).join(' ')));
});
const similar = [];
for (let i = 0; i < indexable.length; i++) {
  for (let j = i + 1; j < indexable.length; j++) {
    let common = 0;
    for (const s of shingles[i]) if (shingles[j].has(s)) common++;
    const share = common / Math.max(1, Math.min(shingles[i].size, shingles[j].size));
    if (share > 0.7) similar.push({ a: indexable[i].path, b: indexable[j].path, share: Math.round(share * 100) });
  }
}
for (const page of indexable) {
  const twins = similar.filter((s) => s.a === page.path || s.b === page.path);
  if (twins.length) report('warning', page.path, 'text mostly the same as other pages', `${twins.length} page(s), up to ${Math.max(...twins.map((t) => t.share))}%`);
}

// ── Output ───────────────────────────────────────────────────────────────────
const group = (severity) => {
  const rules = new Map();
  for (const i of issues.filter((x) => x.severity === severity)) rules.set(i.rule, [...(rules.get(i.rule) ?? []), i]);
  return [...rules].sort((a, b) => b[1].length - a[1].length);
};
const schemaCount = {};
for (const page of html) for (const t of new Set(page.schema)) schemaCount[t] = (schemaCount[t] ?? 0) + 1;
const summary = {
  checkedAt: new Date().toISOString(), base: BASE,
  pages: html.length, indexable: indexable.length, noindex: html.length - indexable.length, inSitemaps: sitemap.size,
  errors: issues.filter((i) => i.severity === 'error').length, warnings: issues.filter((i) => i.severity === 'warning').length,
  medianWords: [...indexable].sort((a, b) => a.words - b.words)[Math.floor(indexable.length / 2)]?.words ?? 0,
  largestPageKb: Math.round(Math.max(0, ...html.map((x) => x.bytes)) / 1024),
  schema: schemaCount,
};
const section = (severity) => group(severity).map(([rule, list]) => `### ${rule} (${list.length})\n${list.slice(0, 8).map((i) => `- \`${i.page}\`${i.detail ? ` — ${i.detail}` : ''}`).join('\n')}${list.length > 8 ? `\n- and ${list.length - 8} more` : ''}`).join('\n\n') || 'None.';
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, 'seo-audit.json'), JSON.stringify({ summary, issues, similar: similar.slice(0, 200), pages: html.map(({ text, levels, ...p }) => ({ ...p, linkedFrom: links.get(p.path)?.size ?? 0 })) }, null, 1));
writeFileSync(path.join(OUT, 'seo-audit.md'), `# SEO audit\n\nChecked ${summary.checkedAt.slice(0, 10)} against ${BASE}.\n\n| Measure | Value |\n| --- | ---: |\n| Pages | ${summary.pages} |\n| Indexable | ${summary.indexable} |\n| Marked noindex | ${summary.noindex} |\n| In sitemaps | ${summary.inSitemaps} |\n| Errors | ${summary.errors} |\n| Warnings | ${summary.warnings} |\n| Median words (indexable) | ${summary.medianWords} |\n| Largest HTML | ${summary.largestPageKb} KB |\n\nStructured data: ${Object.entries(schemaCount).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.\n\n## Errors\n\n${section('error')}\n\n## Warnings\n\n${section('warning')}\n`);

console.log(`SEO audit: ${summary.pages} pages (${summary.indexable} indexable), ${summary.errors} errors, ${summary.warnings} warnings. Report: ${path.join(OUT, 'seo-audit.md')}`);
process.exit(summary.errors ? 1 : 0);
