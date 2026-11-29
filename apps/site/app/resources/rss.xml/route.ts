import { company } from '@/content/site';
import { SITE_URL } from '@/lib/config';
import { allPosts } from '@/lib/posts';

export const dynamic = 'force-static';

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function GET() {
  const items = allPosts().map((p) => `<item><title>${x(p.title)}</title><link>${SITE_URL}/resources/${p.slug}</link><guid>${SITE_URL}/resources/${p.slug}</guid><pubDate>${new Date(`${p.date}T00:00:00Z`).toUTCString()}</pubDate><category>${x(p.category)}</category><description>${x(p.description)}</description></item>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${x(company.product)} resources</title><link>${SITE_URL}/resources</link><description>Guides for school managements</description><language>en-IN</language>${items}</channel></rss>`;
  return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
}
