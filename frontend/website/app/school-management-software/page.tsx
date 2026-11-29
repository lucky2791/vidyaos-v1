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
      <section className="wrap section pb-0" aria-labelledby="same">
        <h2 id="same" className="h2">Is VidyaOS different from one place to another?</h2>
        <p className="mt-4 max-w-3xl text-slate-600">The software is the same everywhere in India. What a school sets for itself is its fee heads and late-fee rules, its grading table or marks only, its holidays and its brand colour. The app’s menus are in English; names, circulars and messages can be typed in your own language, and receipts and report cards print English and Devanagari.</p>
        <p className="mt-3 max-w-3xl text-slate-600">Onboarding and support are online, by phone and WhatsApp. Schools near Varanasi and Lucknow can also ask for a visit.</p>
      </section>
      <LinkGrid title="States" links={STATES.filter((s) => !s.ut).map((s) => ({ href: `${base}/${s.slug}`, label: s.name }))} />
      <LinkGrid title="Union territories" links={STATES.filter((s) => s.ut).map((s) => ({ href: `${base}/${s.slug}`, label: s.name }))} />
      <LinkGrid title="Cities" links={CITIES.filter((c) => !STATES.some((s) => s.slug === c.slug)).map((c) => ({ href: `${base}/${c.slug}`, label: c.name }))} />
    </>
  );
}
