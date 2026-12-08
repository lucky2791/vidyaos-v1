import { SITEMAPS, sitemapXml } from '@/lib/sitemaps';

export const dynamic = 'force-static';
export const generateStaticParams = () => Object.keys(SITEMAPS).map((n) => ({ name: `${n}.xml` }));

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const key = name.replace(/\.xml$/, '');
  if (!(key in SITEMAPS)) return new Response('Not found', { status: 404 });
  return sitemapXml(key);
}
