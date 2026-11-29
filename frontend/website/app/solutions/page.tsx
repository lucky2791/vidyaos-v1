import { LinkGrid } from '@/components/Landing';
import { PageHead } from '@/components/ui';
import { SOLUTIONS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const metadata = meta('/solutions', 'School software solutions', 'Fee management, attendance, parent app, circulars, reports and multi-campus use of VidyaOS.');

export default function Index() {
  return (
    <>
      <PageHead title="What do you want to solve?" summary="Choose the job you care about most to see how VidyaOS does it." />
      <div className="section" />
      <LinkGrid title="Choose one" links={SOLUTIONS.map((t) => ({ href: `/solutions/${t.slug}`, label: t.name }))} />
    </>
  );
}
