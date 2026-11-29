import { ContactButtons, Icon, PageHead } from '@/components/ui';
import { featureGroups } from '@/content/site';
import { meta } from '@/lib/seo';

export const metadata = meta('/features', 'Features of VidyaOS school software', 'Attendance, fees and online payment, circulars, parent and teacher app, timetable, exams, bus tracking, reports and roles: what VidyaOS does today.');

export default function Features() {
  return (
    <>
      <PageHead title="What can VidyaOS do?" summary="Everything marked below as available works in the product today. Items marked “Coming soon” are not available yet." />
      <div className="wrap section grid gap-12">
        {featureGroups.map((g) => (
          <section key={g.group} aria-label={g.group}>
            <h2 className="flex items-center gap-3 text-2xl"><span className="inline-grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-brand"><Icon name={g.icon} className="h-5 w-5" /></span>{g.group}</h2>
            <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((f) => (
                <li key={f.title} className="card">
                  <h3 className="text-base">{f.title}</h3>
                  {f.status === 'coming_soon' && <span className="mt-2 inline-block rounded-full bg-amber/20 px-2.5 py-0.5 text-xs font-bold text-amber-ink">Coming soon</span>}
                  <p className="mt-2 text-sm text-slate-600">{f.text}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <ContactButtons />
      </div>
    </>
  );
}
