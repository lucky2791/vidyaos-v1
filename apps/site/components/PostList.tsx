import Link from 'next/link';
import { categories, categorySlug, prettyDate, type Post } from '@/lib/posts';

export function CategoryChips({ current }: { current?: string }) {
  const chip = (href: string, label: string, on: boolean) => (
    <li key={href}><Link href={href} aria-current={on ? 'page' : undefined} className={`inline-block rounded-full border px-4 py-2 text-sm font-medium ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 text-navy hover:border-brand'}`}>{label}</Link></li>
  );
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Categories">
      {chip('/resources', 'All', !current)}
      {categories().map((c) => chip(`/resources/category/${categorySlug(c)}`, c, current === c))}
    </ul>
  );
}

export function PostList({ posts }: { posts: Post[] }) {
  return (
    <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((p) => (
        <li key={p.slug} className="card flex flex-col">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand">{p.category}</p>
          <h2 className="mt-2 text-lg"><Link href={`/resources/${p.slug}`} className="hover:underline">{p.title}</Link></h2>
          <p className="mt-2 flex-1 text-sm text-slate-600">{p.description}</p>
          <p className="mt-4 text-xs text-slate-500"><time dateTime={p.date}>{prettyDate(p.date)}</time> · {p.minutes} min read</p>
        </li>
      ))}
    </ul>
  );
}
