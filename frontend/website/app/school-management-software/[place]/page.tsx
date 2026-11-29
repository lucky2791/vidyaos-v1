import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs, LinkGrid, WhatItDoes } from '@/components/Landing';
import { ContactButtons, Faq, JsonLd, PageHead } from '@/components/ui';
import { company } from '@/content/site';
import { BOARDS, CITIES, STATES, cityIndexable, stateIndexable, stateOf, type State } from '@/content/seo';
import { faqLd, meta } from '@/lib/seo';

/** One page per state, union territory and city, built from content/seo.ts. */
export const dynamicParams = false;
export const generateStaticParams = () => [...new Set([...STATES.map((s) => s.slug), ...CITIES.map((c) => c.slug)])].map((place) => ({ place }));

// A union territory that is also a city (Chandigarh) gets the state page.
const find = (slug: string) => {
  const state = STATES.find((s) => s.slug === slug);
  if (state) return { state, city: undefined };
  const city = CITIES.find((c) => c.slug === slug);
  return city ? { state: stateOf(city.state), city } : null;
};

const boardsOf = (s: State) => ['CBSE', 'ICSE (CISCE)', ...(s.board ? [s.board] : [])];
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]!);

const languageAnswer = (s: State) => {
  const local = s.languages.filter((l) => l !== 'English');
  if (!local.length) return 'The app’s menus are in English, which is what schools there commonly use.';
  return `The app’s menus are in English. Names, circulars and messages can be typed in ${list(local)}. ${s.devanagari ? 'Devanagari text also prints on receipts and report cards.' : 'PDF receipts and report cards currently print English and Devanagari only.'}`;
};

function content(place: string) {
  const f = find(place);
  if (!f) return null;
  const { state, city } = f;
  const name = city?.name ?? state.name;
  const where = city ? `${city.name}, ${state.name}` : state.name;
  const inOffice = city?.name === 'Varanasi' || city?.name === 'Lucknow';
  const support = inOffice ? city!.note! : `Schools in ${name} are onboarded and supported online, by phone and WhatsApp. Our offices are in Varanasi and Lucknow.`;
  const faq = [
    { q: `Is VidyaOS available to schools in ${name}?`, a: `Yes. ${support}` },
    { q: `Which boards in ${state.name} can use it?`, a: `Schools following ${list(boardsOf(state))} can use it. The school chooses its own grade table or shows marks only.` },
    { q: `Which languages can we use in ${name}?`, a: languageAnswer(state) },
    { q: `Does it work if the internet in ${name} is unreliable?`, a: 'Attendance can be marked without internet and is sent when the connection returns. Online payments need internet.' },
  ];
  return {
    state, city, name, where, support, faq,
    // Long names get a shorter heading so the title is not cut off in results.
    title: ((t) => (t.length > 55 ? `School software for ${name}` : t))(city ? `School management software in ${city.name}` : `School management software for ${state.name}`),
    description: ((d) => (d.length > 160 ? `VidyaOS for schools in ${name}: attendance, fees, circulars and a parent app.` : d))(`VidyaOS for schools in ${where}: attendance, fees with online payment, circulars and a parent app. ${boardsOf(state).slice(0, 2).join(', ')}${state.board ? ' and state board' : ''} schools.`),
    summary: `VidyaOS is school management software for schools in ${where}. It covers attendance, fees, circulars and a parent and teacher app. ${inOffice ? support : 'Onboarding and support are online.'}`,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ place: string }> }) {
  const { place } = await params;
  const c = content(place);
  if (!c) return {};
  return {
    ...meta(`/school-management-software/${place}`, c.title, c.description),
    ...((c.city ? !cityIndexable(c.city) : !stateIndexable(c.state)) ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function Place({ params }: { params: Promise<{ place: string }> }) {
  const { place } = await params;
  const c = content(place);
  if (!c) notFound();
  const { state, city } = c;
  const cities = CITIES.filter((x) => x.state === state.slug && x.slug !== place);
  const base = '/school-management-software';

  return (
    <>
      <PageHead title={c.title} summary={c.summary} />
      <Breadcrumbs items={[{ name: 'Places', path: base }, ...(city ? [{ name: state.name, path: `${base}/${state.slug}` }] : []), { name: c.name, path: `${base}/${place}` }]} />
      <section className="wrap section grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-4 text-slate-700">
          <h2 className="h2">Schools in {c.where}</h2>
          <p>{state.name} is a {state.ut ? 'union territory' : 'state'} where {list(state.languages)} {state.languages.length > 1 ? 'are' : 'is'} widely used. Schools there commonly follow {list(boardsOf(state))}.</p>
          <p>{c.support}</p>
          {!city && state.note && <p>{state.note}</p>}
          {city?.note && !['Varanasi', 'Lucknow'].includes(city.name) && <p>{city.note}</p>}
          <div className="mt-2 flex flex-wrap gap-3"><Link href="/demo" className="btn-primary">Book free demo</Link><ContactButtons /></div>
        </div>
        <aside className="card" aria-label="At a glance">
          <h2 className="text-lg">At a glance</h2>
          <dl className="mt-3 grid gap-3 text-sm">
            <div><dt className="font-semibold text-slate-500">Boards</dt><dd>{list(boardsOf(state))}</dd></div>
            <div><dt className="font-semibold text-slate-500">Languages</dt><dd>{list(state.languages)}</dd></div>
            <div><dt className="font-semibold text-slate-500">Support</dt><dd>{city && ['Varanasi', 'Lucknow'].includes(city.name) ? 'Office in the city, phone and WhatsApp' : 'Online, phone and WhatsApp'}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-slate-500">Last updated {company.lastUpdated}</p>
        </aside>
      </section>
      <WhatItDoes />
      <Faq items={c.faq} title={`Questions from schools in ${c.name}`} />
      <LinkGrid title={city ? `Other cities in ${state.name}` : `Cities in ${state.name}`} links={cities.map((x) => ({ href: `${base}/${x.slug}`, label: x.name }))} />
      <LinkGrid title="By board" links={BOARDS.map((b) => ({ href: `/boards/${b.slug}`, label: b.name }))} />
      <JsonLd data={faqLd(c.faq)} />
    </>
  );
}
