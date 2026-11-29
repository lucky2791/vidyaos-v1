import { BOARDS, SOLUTIONS, type Topic } from '@/content/seo';
import { company } from '@/content/site';
import { SITE_URL } from '@/lib/config';
import { allPosts } from '@/lib/posts';

export const dynamic = 'force-static';

/** The solutions, boards and guides as plain text, built from the same content as the pages. */
export function GET() {
  const topics = (heading: string, base: string, list: Topic[]) => `## ${heading}\n\n` + list.map((t) =>
    `### ${t.title}\n${SITE_URL}${base}/${t.slug}\n\n${t.intro}\n\n${t.points.map(([h, x]) => `- ${h}: ${x}`).join('\n')}\n\n${t.faq.map((f) => `Q: ${f.q}\nA: ${f.a}`).join('\n')}`).join('\n\n');
  const text = (html: string) => html.replace(/<\/(p|li|h2|h3)>/g, '\n').replace(/<li>/g, '- ').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
  const body = [
    `# ${company.productLong}: full text`,
    `> ${company.summary} Made by ${company.name}. Last updated ${company.lastUpdated}. Short version: ${SITE_URL}/llms.txt`,
    topics('Solutions', '/solutions', SOLUTIONS),
    topics('By board', '/boards', BOARDS),
    '## Guides\n\n' + allPosts().map((p) => `### ${p.title}\n${SITE_URL}/resources/${p.slug} (${p.date})\n\n${text(p.html)}`).join('\n\n'),
  ].join('\n\n');
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
