import type { MetadataRoute } from 'next';
import { company } from '@/content/site';
import { SITE_URL } from '@/lib/config';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['', '/features', '/apps', '/pricing', '/security', '/about', '/demo', '/privacy', '/terms'].map((p) => ({ url: `${SITE_URL}${p}`, lastModified: company.lastUpdated }));
}
