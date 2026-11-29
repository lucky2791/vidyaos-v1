import { BOARDS, CITIES, SOLUTIONS, STATES, cityIndexable } from '@/content/seo';
import { company } from '@/content/site';
import { SITE_URL } from './config';
import { allPosts, categories, categorySlug } from './posts';

/** One sitemap per kind of page. Pages kept out of search engines are not listed. */
export const SITEMAPS: Record<string, () => [string, string][]> = {
  pages: () => ['', '/features', '/apps', '/pricing', '/security', '/about', '/demo', '/privacy', '/terms'].map((p) => [p, company.lastUpdated]),
  states: () => ['', ...STATES.map((s) => `/${s.slug}`)].map((p) => [`/school-management-software${p}`, company.lastUpdated]),
  cities: () => CITIES.filter((c) => cityIndexable(c) && !STATES.some((s) => s.slug === c.slug)).map((c) => [`/school-management-software/${c.slug}`, company.lastUpdated]),
  boards: () => ['', ...BOARDS.map((b) => `/${b.slug}`)].map((p) => [`/boards${p}`, company.lastUpdated]),
  solutions: () => ['', ...SOLUTIONS.map((s) => `/${s.slug}`)].map((p) => [`/solutions${p}`, company.lastUpdated]),
  blog: () => [['/resources', allPosts()[0]!.date], ...categories().map((c): [string, string] => [`/resources/category/${categorySlug(c)}`, allPosts()[0]!.date]), ...allPosts().map((p): [string, string] => [`/resources/${p.slug}`, p.date])],
};

export const xmlResponse = (body: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, { headers: { 'content-type': 'application/xml; charset=utf-8' } });

export const sitemapXml = (name: string) => xmlResponse(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${SITEMAPS[name]!().map(([p, d]) => `<url><loc>${SITE_URL}${p}</loc><lastmod>${d}</lastmod></url>`).join('')}</urlset>`);
