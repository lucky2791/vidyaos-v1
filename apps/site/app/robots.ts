import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/config';

export const dynamic = 'force-static';

/** Search engines and AI assistants that may read the site. Set one to false to turn it away. */
const BOTS: Record<string, boolean> = {
  Googlebot: true, Bingbot: true, GPTBot: true, 'OAI-SearchBot': true, 'ChatGPT-User': true,
  ClaudeBot: true, 'Claude-User': true, PerplexityBot: true, 'Google-Extended': true,
};

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      ...Object.entries(BOTS).map(([userAgent, ok]) => (ok ? { userAgent, allow: '/', disallow: '/api/' } : { userAgent, disallow: '/' })),
      { userAgent: '*', allow: '/', disallow: '/api/' },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
