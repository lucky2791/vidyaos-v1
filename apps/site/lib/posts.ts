import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { marked } from 'marked';

/**
 * Articles are Markdown files in content/posts, with a short header:
 * title, category, date (YYYY-MM-DD) and description. The file name is the address.
 * Only trusted authors write here: the text is turned into HTML as it is.
 */
export interface Post { slug: string; title: string; category: string; date: string; description: string; html: string; minutes: number }

const DIR = path.join(process.cwd(), 'content', 'posts');
export const AUTHOR = 'Ethersoftex team';

let cache: Post[] | null = null;

export function allPosts(): Post[] {
  if (cache && process.env.NODE_ENV === 'production') return cache;
  cache = readdirSync(DIR).filter((f) => f.endsWith('.md')).map((file) => {
    const raw = readFileSync(path.join(DIR, file), 'utf8').replace(/\r\n/g, '\n');
    const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    if (!m) throw new Error(`${file}: the header between --- lines is missing`);
    const head = Object.fromEntries(m[1]!.split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
    for (const key of ['title', 'category', 'date', 'description']) if (!head[key]) throw new Error(`${file}: "${key}" is missing`);
    const body = m[2]!;
    return {
      slug: file.replace(/\.md$/, ''), title: head.title!, category: head.category!, date: head.date!, description: head.description!,
      html: marked.parse(body, { async: false }) as string, minutes: Math.max(1, Math.round(body.split(/\s+/).length / 200)),
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
  return cache;
}

export const categorySlug = (c: string) => c.toLowerCase();
export const categories = () => [...new Set(allPosts().map((p) => p.category))].sort();
export const prettyDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
