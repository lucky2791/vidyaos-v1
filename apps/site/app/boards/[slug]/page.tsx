import { notFound } from 'next/navigation';
import { TopicPage } from '@/components/Landing';
import { BOARDS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const dynamicParams = false;
export const generateStaticParams = () => BOARDS.map((b) => ({ slug: b.slug }));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = BOARDS.find((b) => b.slug === slug);
  return t ? meta(`/boards/${slug}`, t.title, t.description) : {};
}

export default async function Board({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const topic = BOARDS.find((b) => b.slug === slug);
  if (!topic) notFound();
  return <TopicPage topic={topic} section="boards" sectionName="Boards" others={BOARDS} />;
}
