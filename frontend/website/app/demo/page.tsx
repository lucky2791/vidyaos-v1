import { DemoForm } from '@/components/DemoForm';
import { ContactButtons, JsonLd, PageHead } from '@/components/ui';
import { company, onboarding } from '@/content/site';
import { meta, officesLd } from '@/lib/seo';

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
      <section className="wrap section pt-0" aria-labelledby="next">
        <h2 id="next" className="h2">What happens next?</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-4">
          {onboarding.map((step, i) => <li key={step.title} className="card"><h3 className="text-lg">{i + 1}. {step.title}</h3><p className="mt-2 text-sm text-slate-600">{step.text}</p></li>)}
        </ol>
      </section>
      <JsonLd data={officesLd()} />
    </>
  );
}
