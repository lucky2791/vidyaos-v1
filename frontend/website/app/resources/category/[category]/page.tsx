import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/Landing';
import { CategoryChips, PostList } from '@/components/PostList';
import { PageHead } from '@/components/ui';
import { allPosts, categories, categorySlug } from '@/lib/posts';
import { meta } from '@/lib/seo';

export const dynamicParams = false;
export const generateStaticParams = () => categories().map((c) => ({ category: categorySlug(c) }));

const find = (slug: string) => categories().find((c) => categorySlug(c) === slug);

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const name = find(category);
  // A list of links: followed by search engines, not offered as a result.
  return name ? { ...meta(`/resources/category/${category}`, `${name} articles for schools`, `Articles about ${name.toLowerCase()} for school managements, from the makers of VidyaOS.`), robots: { index: false, follow: true } } : {};
}

export default async function Category({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const name = find(category);
  if (!name) notFound();
  return (
    <>
      <PageHead title={`${name} articles`} summary={`Guides about ${name.toLowerCase()} for schools in India.`} />
      <Breadcrumbs items={[{ name: 'Guides', path: '/resources' }, { name, path: `/resources/category/${categorySlug(name)}` }]} />
      <div className="wrap section">
        <CategoryChips current={name} />
        <PostList posts={allPosts().filter((p) => p.category === name)} />
      </div>
    </>
  );
}
