import { ArrowRight, Check, Download, Monitor, Smartphone, WifiOff } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { DemoForm } from '@/components/DemoForm';
import { PlanCards } from '@/components/PlanCards';
import { Reveal } from '@/components/Reveal';
import { Showcase } from '@/components/Showcase';
import { ContactButtons, Faq, Icon, JsonLd, KeyFacts } from '@/components/ui';
import { company, hero, highlights, keyFacts, onboarding, problems, trust } from '@/content/site';
import { loadPlans } from '@/lib/plans';
import { faqLd, meta, softwareLd } from '@/lib/seo';

export const metadata = {
  ...meta('/', 'School management software for Indian schools', company.summary),
  title: { absolute: 'VidyaOS — School management software for Indian schools' },
};

export default async function Home() {
  const plans = await loadPlans();
  return (
    <>
      <section className="hero-bg overflow-hidden text-white">
        <div className="wrap grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2">
          <div>
            <h1 className="text-3xl leading-tight text-white sm:text-5xl">{hero.title}</h1>
            <p className="mt-5 text-lg text-blue-100">{hero.sub}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/demo" className="btn bg-amber text-navy hover:bg-amber/90">Book free demo</Link>
              <Link href="/features" className="btn-ghost-dark">See features <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            </div>
          </div>
          <div className="relative pb-10 pr-6">
            <Image src="/screens/admin-dashboard.png" alt="VidyaOS admin dashboard on a laptop" width={1440} height={900} priority sizes="(max-width: 1024px) 100vw, 560px" className="h-auto w-full rounded-xl2 border border-white/20 shadow-2xl" />
            <Image src="/screens/parent-app.png" alt="VidyaOS parent app on a phone" width={390} height={844} priority sizes="140px" className="absolute bottom-0 right-0 h-auto w-[28%] max-w-[140px] rounded-2xl border-4 border-slate-900 shadow-2xl" />
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200 bg-slate-50" aria-label="Why VidyaOS">
        <ul className="wrap flex flex-wrap justify-center gap-x-8 gap-y-2 py-5 text-sm font-semibold text-navy">
          {trust.map((t) => <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-ok" aria-hidden />{t}</li>)}
        </ul>
      </section>

      <section className="section">
        <div className="wrap grid gap-10 lg:grid-cols-[1.6fr_1fr]">
          <div>
            <h2 className="h2">What changes in your school?</h2>
            <p className="lead">{company.summary}</p>
            <ul className="mt-8 grid gap-4">
              {problems.map((p, i) => (
                <li key={p.from}><Reveal delay={i * 0.06} className="card">
                  <p className="text-sm font-semibold text-slate-500 line-through decoration-slate-400">{p.from}</p>
                  <p className="mt-1 font-medium text-navy">{p.to}</p>
                </Reveal></li>
              ))}
            </ul>
          </div>
          <KeyFacts facts={keyFacts} />
        </div>
      </section>

      <section className="section bg-slate-50">
        <div className="wrap">
          <h2 className="h2">What does it do?</h2>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {highlights.map((h, i) => (
              <Reveal key={h.title} delay={i * 0.05}>
                <Link href="/features" className="card block h-full transition hover:border-brand">
                  <span className="inline-grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-brand"><Icon name={h.icon} className="h-5 w-5" /></span>
                  <h3 className="mt-4 text-lg">{h.title}</h3>
                  <p className="mt-2 text-slate-600">{h.text}</p>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2 className="h2">One app, three experiences</h2>
          <Showcase />
        </div>
      </section>

      <section className="section bg-slate-50">
        <div className="wrap">
          <h2 className="h2">Does VidyaOS work offline, and how is it installed?</h2>
          <p className="lead">Yes. It opens without internet with the last data, and attendance marked offline is sent later. It installs from the browser, with no app store needed.</p>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[[Smartphone, 'Android', 'Open in Chrome and tap “Install app”.'], [Smartphone, 'iPhone / iPad', 'Open in Safari, then “Add to Home Screen”.'], [Monitor, 'Desktop', 'Install from Chrome or Edge.'], [WifiOff, 'Offline', 'Mark attendance; it syncs when internet returns.']].map(([I, t, d]) => {
              const C = I as typeof Download;
              return <div key={t as string} className="card"><C className="h-6 w-6 text-brand" aria-hidden /><h3 className="mt-3">{t as string}</h3><p className="mt-1 text-sm text-slate-600">{d as string}</p></div>;
            })}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2 className="h2">How does onboarding work?</h2>
          <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {onboarding.map((s, i) => (
              <li key={s.title} className="card"><span className="inline-grid h-9 w-9 place-items-center rounded-full bg-navy font-bold text-white">{i + 1}</span><h3 className="mt-3">{s.title}</h3><p className="mt-1 text-sm text-slate-600">{s.text}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section bg-slate-50">
        <div className="wrap">
          <h2 className="h2">What does it cost?</h2>
          <p className="lead">Priced per student, GST extra. <Link className="font-semibold text-brand underline" href="/pricing">Compare the plans</Link>.</p>
          <PlanCards data={plans} />
        </div>
      </section>

      <Faq />

      <section className="hero-bg section text-white">
        <div className="wrap grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="h2 text-white">See it with your own school in mind</h2>
            <p className="mt-3 text-blue-100">Book a free demo. We will call you within 1 working day.</p>
            <div className="mt-6"><ContactButtons dark /></div>
          </div>
          <DemoForm />
        </div>
      </section>
      <JsonLd data={[softwareLd((plans?.plans ?? []).filter((p) => p.pricePaise > 0).map((p) => ({ name: p.name, priceInr: p.pricePaise / 100 }))), faqLd()]} />
    </>
  );
}
