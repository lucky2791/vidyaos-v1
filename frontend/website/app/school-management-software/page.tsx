import { LinkGrid } from '@/components/Landing';
import { PageHead } from '@/components/ui';
import { CITIES, STATES } from '@/content/seo';
import { meta } from '@/lib/seo';

export const metadata = meta('/school-management-software', 'School management software across India', 'VidyaOS serves schools in every state and union territory of India with online onboarding and support. Find your state or city.');

const base = '/school-management-software';

export default function Places() {
  return (
    <>
      <PageHead title="Which places does VidyaOS serve?" summary="Schools anywhere in India can use VidyaOS, with onboarding and support online. Our offices are in Varanasi and Lucknow." />
      <div className="section" />
      <LinkGrid title="States" links={STATES.filter((s) => !s.ut).map((s) => ({ href: `${base}/${s.slug}`, label: s.name }))} />
      <LinkGrid title="Union territories" links={STATES.filter((s) => s.ut).map((s) => ({ href: `${base}/${s.slug}`, label: s.name }))} />
      <LinkGrid title="Cities" links={CITIES.filter((c) => !STATES.some((s) => s.slug === c.slug)).map((c) => ({ href: `${base}/${c.slug}`, label: c.name }))} />
    </>
  );
}
