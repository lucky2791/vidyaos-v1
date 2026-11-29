import Link from 'next/link';
import { Breadcrumbs, WhatItDoes } from '@/components/Landing';
import { PageHead } from '@/components/ui';
import { SOLUTIONS } from '@/content/seo';
import { meta } from '@/lib/seo';

export const metadata = meta('/solutions', 'School software solutions', 'Fee management, attendance, parent app, circulars, reports and multi-campus use of VidyaOS.');

export default function Index() {
  return (
    <>
      <PageHead title="What do you want to solve?" summary="Choose the job you care about most to see how VidyaOS does it." />
      <Breadcrumbs items={[{ name: 'Solutions', path: '/solutions' }]} />
      <section className="wrap section">
        <h2 className="h2">Choose one</h2>
        <p className="mt-4 max-w-3xl text-slate-600">Each page shows how VidyaOS handles one job in a school, what you set up once, what happens every day, and the questions schools ask about it.</p>
        <ul className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {SOLUTIONS.map((t) => (
            <li key={t.slug} className="card">
              <h3 className="text-lg"><Link href={`/solutions/${t.slug}`} className="hover:text-brand">{t.name}</Link></h3>
              <p className="mt-2 text-sm text-slate-600">{t.intro}</p>
            </li>
          ))}
        </ul>
      </section>
      <WhatItDoes />
    </>
  );
}
