import { ArrowRight, Check, Download, Monitor, Smartphone, WifiOff } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { DemoForm } from '@/components/DemoForm';
import { PlanCards } from '@/components/PlanCards';
import { Reveal } from '@/components/Reveal';
import { Showcase } from '@/components/Showcase';
import { ContactButtons, Faq, Icon, JsonLd, KeyFacts } from '@/components/ui';
import { company, hero, highlights, keyFacts, onboarding, problems, trust } from '@/content/site';
import { APP_URL } from '@/lib/config';
import { loadPlans } from '@/lib/plans';
import { faqLd, meta, softwareLd } from '@/lib/seo';

export const metadata = {
  ...meta('/', 'School management software for Indian schools', company.summary),
  title: { absolute: 'VidyaOS — School management software for Indian schools' },
};

const SPOTLIGHTS = [
  { eyebrow: 'For teachers', title: 'How fast is attendance?', text: 'Open the class, mark all present, change the few who are not. It works without internet and syncs later.', image: '/screens/teacher-app.png', alt: 'Teacher app showing classes waiting for attendance', points: ['Present, Absent, Late and Half-day', 'Parents of absent children are told', 'Homework and marks from the same app'] },
  { eyebrow: 'For parents', title: 'What do parents see?', text: 'Their own children only: today’s attendance, fees due, circulars, homework, results and the school bus.', image: '/screens/parent-app.png', alt: 'Parent app showing attendance and a fee due with a Pay now button', points: ['Pay fees by UPI, card or net banking', 'Receipts stay in the app', 'Sign in with a mobile OTP'] },
];

export default async function Home() {
  const plans = await loadPlans();
  return (
    <>
      <section className="hero-bg overflow-hidden text-white">
        <div className="wrap pt-14 text-center sm:pt-20">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold text-blue-100">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" aria-hidden />Made in India · Varanasi &amp; Lucknow
          </p>
          <h1 className="mx-auto mt-6 max-w-4xl text-4xl leading-[1.1] text-white sm:text-6xl">
            Run your whole school from <span className="shine">one app</span> — on the laptop and on every phone.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-blue-100 sm:text-lg">{hero.sub}</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link href="/demo" className="btn-amber">Book free demo</Link>
            <Link href="/features" className="btn-ghost-dark">See features <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          </div>
          <p className="mt-4 text-sm text-blue-200">Or <a className="font-semibold text-white underline underline-offset-4" href={`${APP_URL}/register`}>register your school online</a></p>

          <div className="relative mx-auto mt-12 max-w-5xl pb-14 sm:mt-16">
            <div className="browser">
              <div className="browser-bar" aria-hidden><i /><i /><i /></div>
              <Image src="/screens/admin-dashboard.png" alt="VidyaOS admin dashboard with attendance, fee collection and defaulters" width={1440} height={900} priority sizes="(max-width: 1024px) 100vw, 1024px" className="h-auto w-full" />
            </div>
            <div className="phone-frame absolute -bottom-0 right-0 w-[26%] max-w-[210px] sm:-right-6">
              <Image src="/screens/parent-app.png" alt="VidyaOS parent app on a phone" width={390} height={844} priority sizes="210px" className="h-auto w-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200" aria-label="Why VidyaOS">
        <ul className="wrap flex flex-wrap justify-center gap-3 py-6 text-sm font-semibold text-navy">
          {trust.map((t) => <li key={t} className="flex items-center gap-2 rounded-full bg-slate-50 px-4 py-2"><Check className="h-4 w-4 text-ok" aria-hidden />{t}</li>)}
        </ul>
      </section>

      <section className="section">
        <div className="wrap grid items-start gap-12 lg:grid-cols-[1.5fr_1fr]">
          <div>
            <p className="eyebrow">Before and after</p>
            <h2 className="h2 mt-3">What changes in your school?</h2>
            <p className="lead">{company.summary}</p>
            <ul className="mt-8 grid gap-4">
              {problems.map((p, i) => (
                <li key={p.from}><Reveal delay={i * 0.06} className="card lift flex gap-4">
                  <span className="icon-tile"><Check className="h-5 w-5" aria-hidden /></span>
                  <span><span className="block text-sm font-medium text-slate-500 line-through">{p.from}</span><span className="mt-1 block font-semibold text-navy">{p.to}</span></span>
                </Reveal></li>
              ))}
            </ul>
          </div>
          <div className="lg:sticky lg:top-24"><KeyFacts facts={keyFacts} /></div>
        </div>
      </section>

      <section className="section tint">
        <div className="wrap">
          <div className="text-center">
            <p className="eyebrow">Features</p>
            <h2 className="h2 mt-3">What does it do?</h2>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {highlights.map((h, i) => (
              <Reveal key={h.title} delay={i * 0.05}>
                <Link href="/features" className="card lift group block h-full">
                  <span className="icon-tile"><Icon name={h.icon} className="h-5 w-5" /></span>
                  <h3 className="mt-5 text-xl">{h.title}</h3>
                  <p className="mt-2 text-slate-600">{h.text}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand">Learn more <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden /></span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {SPOTLIGHTS.map((s, i) => (
        <section key={s.title} className="section">
          <div className={`wrap grid items-center gap-12 lg:grid-cols-2 ${i % 2 ? 'lg:[&>*:first-child]:order-2' : ''}`}>
            <Reveal>
              <p className="eyebrow">{s.eyebrow}</p>
              <h2 className="h2 mt-3">{s.title}</h2>
              <p className="lead">{s.text}</p>
              <ul className="mt-6 grid gap-3">{s.points.map((p) => <li key={p} className="flex items-center gap-3 font-medium text-navy"><span className="inline-grid h-6 w-6 place-items-center rounded-full bg-emerald-50"><Check className="h-4 w-4 text-ok" aria-hidden /></span>{p}</li>)}</ul>
              <Link href="/apps" className="btn-light mt-8">See the apps <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            </Reveal>
            <div className="tint grid place-items-center rounded-[2rem] py-10">
              <div className="phone-frame w-[250px]"><Image src={s.image} alt={s.alt} width={390} height={844} sizes="250px" className="h-auto w-full" /></div>
            </div>
          </div>
        </section>
      ))}

      <section className="section tint">
        <div className="wrap text-center">
          <p className="eyebrow">Three experiences</p>
          <h2 className="h2 mt-3">One app, three experiences</h2>
          <div className="text-left sm:text-center"><Showcase /></div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <p className="eyebrow">Install</p>
          <h2 className="h2 mt-3">Does VidyaOS work offline, and how is it installed?</h2>
          <p className="lead">Yes. It opens without internet with the last data, and attendance marked offline is sent later. It installs from the browser, with no app store needed.</p>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[[Smartphone, 'Android', 'Open in Chrome and tap “Install app”.'], [Smartphone, 'iPhone / iPad', 'Open in Safari, then “Add to Home Screen”.'], [Monitor, 'Desktop', 'Install from Chrome or Edge.'], [WifiOff, 'Offline', 'Mark attendance; it syncs when internet returns.']].map(([I, t, d]) => {
              const C = I as typeof Download;
              return <div key={t as string} className="card lift"><span className="icon-tile"><C className="h-5 w-5" aria-hidden /></span><h3 className="mt-4">{t as string}</h3><p className="mt-1 text-sm text-slate-600">{d as string}</p></div>;
            })}
          </div>
        </div>
      </section>

      <section className="section tint">
        <div className="wrap">
          <div className="text-center">
            <p className="eyebrow">Getting started</p>
            <h2 className="h2 mt-3">How does onboarding work?</h2>
          </div>
          <ol className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {onboarding.map((s, i) => (
              <li key={s.title} className="card relative"><span className="text-5xl font-black text-brand/15" aria-hidden>0{i + 1}</span><h3 className="mt-2 text-lg">{s.title}</h3><p className="mt-1 text-sm text-slate-600">{s.text}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="text-center">
            <p className="eyebrow">Pricing</p>
            <h2 className="h2 mt-3">What does it cost?</h2>
            <p className="mt-3 text-slate-600">Priced per student, GST extra. <Link className="font-semibold text-brand underline" href="/pricing">Compare the plans</Link>.</p>
          </div>
          <div className="text-center"><PlanCards data={plans} /></div>
        </div>
      </section>

      <Faq />

      <section className="pb-16 sm:pb-24">
        <div className="wrap">
          <div className="hero-bg overflow-hidden rounded-[2rem] px-5 py-10 text-white sm:px-10 sm:py-14">
            <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
              <div>
                <h2 className="h2 text-white">See it with your own school in mind</h2>
                <p className="mt-4 text-blue-100">Book a free demo. We will call you within 1 working day.</p>
                <div className="mt-7"><ContactButtons dark /></div>
              </div>
              <DemoForm />
            </div>
          </div>
        </div>
      </section>
      <JsonLd data={[softwareLd((plans?.plans ?? []).filter((p) => p.pricePaise > 0).map((p) => ({ name: p.name, priceInr: p.pricePaise / 100 }))), faqLd()]} />
    </>
  );
}
