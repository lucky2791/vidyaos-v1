import { SITE_URL } from '@/lib/config';
import { SITEMAPS, xmlResponse } from '@/lib/sitemaps';

export const dynamic = 'force-static';

export function GET() {
  const parts = Object.entries(SITEMAPS).filter(([, urls]) => urls().length).map(([name]) => `<sitemap><loc>${SITE_URL}/sitemaps/${name}.xml</loc></sitemap>`);
  return xmlResponse(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${parts.join('')}</sitemapindex>`);
}
