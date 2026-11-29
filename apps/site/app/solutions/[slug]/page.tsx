import { notFound } from 'next/navigation';
import { TopicPage } from '@/components/Landing';
import { SOLUTIONS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const dynamicParams = false;
export const generateStaticParams = () => SOLUTIONS.map((s) => ({ slug: s.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = SOLUTIONS.find((s) => s.slug === slug);
  return t ? meta(`/solutions/${slug}`, t.title, t.description) : {};
}

export default async function Solution({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const topic = SOLUTIONS.find((s) => s.slug === slug);
  if (!topic) notFound();
  return <TopicPage topic={topic} section="solutions" sectionName="Solutions" others={SOLUTIONS} />;
}
