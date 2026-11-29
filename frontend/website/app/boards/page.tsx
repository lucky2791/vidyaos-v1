import Link from 'next/link';
import { Breadcrumbs, WhatItDoes } from '@/components/Landing';
import { PageHead } from '@/components/ui';
import { BOARDS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const metadata = meta('/boards', 'School software by board', 'How VidyaOS suits CBSE, ICSE and state board schools in India: grading, report cards and language on printed documents.');

export default function Index() {
  return (
    <>
      <PageHead title="Which boards does VidyaOS suit?" summary="VidyaOS is not tied to a board. A school uses the built-in CBSE grade table, its own table, or marks only." />
      <Breadcrumbs items={[{ name: 'Boards', path: '/boards' }]} />
      <section className="wrap section">
        <h2 className="h2">Choose one</h2>
        <p className="mt-4 max-w-3xl text-slate-600">Attendance, fees, circulars and the parent app work the same for every board. What differs is grading and the language printed on documents; each page below says what applies.</p>
        <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {BOARDS.map((t) => (
            <li key={t.slug} className="card">
              <h3 className="text-lg"><Link href={`/boards/${t.slug}`} className="hover:text-brand">{t.name}</Link></h3>
              <p className="mt-2 text-sm text-slate-600">{t.intro}</p>
            </li>
          ))}
        </ul>
      </section>
      <WhatItDoes />
    </>
  );
}
