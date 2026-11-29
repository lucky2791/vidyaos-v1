import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/Landing';
import { PostList } from '@/components/PostList';
import { ContactButtons, JsonLd } from '@/components/ui';
import { company } from '@/content/site';
import { SITE_URL } from '@/lib/config';
import { AUTHOR, allPosts, prettyDate } from '@/lib/posts';
import { meta } from '@/lib/seo';

export const dynamicParams = false;
export const generateStaticParams = () => allPosts().map((p) => ({ slug: p.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = allPosts().find((x) => x.slug === slug);
  return p ? meta(`/resources/${slug}`, p.title, p.description) : {};
}

export default async function Article({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const posts = allPosts();
  const post = posts.find((p) => p.slug === slug);
  if (!post) notFound();
  // Same category first, then the newest others.
  const related = [...posts.filter((p) => p.slug !== slug && p.category === post.category), ...posts.filter((p) => p.slug !== slug && p.category !== post.category)].slice(0, 3);

  return (
    <>
      <Breadcrumbs items={[{ name: 'Resources', path: '/resources' }, { name: post.title, path: `/resources/${slug}` }]} />
      <article className="wrap max-w-3xl py-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-brand">{post.category}</p>
        <h1 className="mt-2 text-3xl sm:text-4xl">{post.title}</h1>
        <p className="mt-3 text-sm text-slate-500">By {AUTHOR} · <time dateTime={post.date}>{prettyDate(post.date)}</time> · {post.minutes} min read</p>
        <p className="mt-4 text-lg text-slate-700">{post.description}</p>
        <div className="article mt-8" dangerouslySetInnerHTML={{ __html: post.html }} />
        <aside className="card mt-10" aria-label="About the author">
          <p className="font-semibold text-navy">{AUTHOR}</p>
          <p className="mt-1 text-sm text-slate-600">We build VidyaOS at {company.name}, in Varanasi and Lucknow.</p>
          <div className="mt-4 flex flex-wrap gap-3"><Link href="/demo" className="btn-primary">Book free demo</Link><ContactButtons /></div>
        </aside>
      </article>
      <section className="wrap section"><h2 className="h2">Related articles</h2><PostList posts={related} /></section>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'Article', headline: post.title, description: post.description, datePublished: post.date, dateModified: post.date,
        author: { '@type': 'Organization', name: company.name }, publisher: { '@type': 'Organization', name: company.name }, mainEntityOfPage: `${SITE_URL}/resources/${slug}`,
      }} />
    </>
  );
}
