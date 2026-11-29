import { DemoForm } from '@/components/DemoForm';
import { ContactButtons, PageHead } from '@/components/ui';
import { company } from '@/content/site';
import { meta } from '@/lib/seo';

export const metadata = meta('/demo', 'Book a free demo', 'Book a free VidyaOS demo for your school. We call you within 1 working day. Phone and WhatsApp +91 91707 04141.');

export default function Demo() {
  return (
    <>
      <PageHead title="Book a free demo" summary="Tell us about your school and we will call you within 1 working day." />
      <div className="wrap section grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <DemoForm />
        <aside className="grid content-start gap-5" aria-label="Contact and offices">
          <ContactButtons />
          {company.offices.map((o) => (
            <div key={o.city} className="card p-0">
              <div className="p-5"><h2 className="text-lg">{o.city} office</h2><p className="text-sm text-slate-600">{o.area}, {o.region}</p></div>
              <iframe title={`Map: ${o.area}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="h-56 w-full rounded-b-xl2 border-0" src={`https://www.google.com/maps?q=${encodeURIComponent(o.mapQuery)}&output=embed`} />
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
