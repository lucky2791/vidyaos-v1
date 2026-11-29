import { LinkGrid } from '@/components/Landing';
import { PageHead } from '@/components/ui';
import { BOARDS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const metadata = meta('/boards', 'School software by board', 'How VidyaOS suits CBSE, ICSE and state board schools in India.');

export default function Index() {
  return (
    <>
      <PageHead title="Which boards does VidyaOS suit?" summary="VidyaOS is not tied to a board. A school uses the built-in CBSE grade table, its own table, or marks only." />
      <div className="section" />
      <LinkGrid title="Choose one" links={BOARDS.map((t) => ({ href: `/boards/${t.slug}`, label: t.name }))} />
    </>
  );
}
