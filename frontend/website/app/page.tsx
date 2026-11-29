import { ArrowRight, BarChart3, CalendarCheck, CheckCircle2, GraduationCap, Headphones, IndianRupee, Lock, Monitor, Rocket, School, ShieldCheck, Smartphone, UserRound, WifiOff, Zap } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { DemoForm } from '@/components/DemoForm';
import { Hero } from '@/components/Hero';
import { PlanCards } from '@/components/PlanCards';
import { Reveal } from '@/components/Reveal';
import { Showcase } from '@/components/Showcase';
import { ContactButtons, Faq, Icon, JsonLd, KeyFacts } from '@/components/ui';
import { company, featureGroups, highlights, keyFacts, onboarding, problems, securityPoints, trust } from '@/content/site';
import { APP_URL } from '@/lib/config';
import { loadPlans } from '@/lib/plans';
import { faqLd, meta, softwareLd, websiteLd } from '@/lib/seo';

export const metadata = {
  // Shorter than the company summary, which results would cut off.
  ...meta('/', 'School management software for Indian schools', 'School management software for Indian schools: attendance, fees with online payment, circulars, and a parent and teacher app. Works offline.'),
  title: { absolute: 'VidyaOS — School management software for Indian schools' },
};

const STRIP = [
  { icon: WifiOff, tone: 'bg-emerald-50 text-emerald-600', title: 'Works offline', text: 'Attendance syncs later' },
  { icon: Zap, tone: 'bg-amber-50 text-amber-500', title: 'Instant alerts', text: 'Absence and receipts' },
  { icon: Lock, tone: 'bg-blue-50 text-blue-600', title: 'Data kept separate', text: 'Every school on its own' },
  { icon: Headphones, tone: 'bg-violet-50 text-violet-600', title: 'Help and support', text: 'Phone and WhatsApp' },
];

const ROLES = [
  { icon: Monitor, title: 'Admin console', text: 'Students, fees and reports', href: '/features' },
  { icon: UserRound, title: 'Teacher app', text: 'Attendance, homework, marks', href: '/apps' },
  { icon: GraduationCap, title: 'Parent app', text: 'Dues, circulars, school bus', href: '/apps' },
];

// Facts about the product, not usage claims.
const FACTS = [
  { icon: Monitor, value: '3', label: 'apps: office, teacher and parent' },
  { icon: ShieldCheck, value: '6', label: 'ready-made staff and parent roles' },
  { icon: Smartphone, value: '3', label: 'platforms: Android, iPhone, desktop' },
  { icon: IndianRupee, value: '2', label: 'months free when you pay yearly' },
];

const STEP_ICONS = [School, Rocket, BarChart3, CheckCircle2];

export default async function Home() {
  const plans = await loadPlans();
  const marquee = featureGroups.filter((g) => g.group !== 'Coming soon').flatMap((g) => g.items.slice(0, 2).map((i) => i.title));
  return (
    <>
      <section className="wash -mt-24 pt-24">
        <Hero />

        <div className="wrap pb-6">
          <ul className="grid gap-4 rounded-3xl border border-white bg-white/90 p-4 shadow-[0_20px_45px_-28px_rgba(11,27,77,0.4)] sm:grid-cols-2 lg:grid-cols-4">
            {STRIP.map((s) => (
              <li key={s.title} className="flex items-center gap-3 lg:border-r lg:border-slate-100 lg:last:border-0">
                <span className={`soft-icon ${s.tone}`}><s.icon className="h-5 w-5" aria-hidden /></span>
                <span><b className="block text-sm text-navy">{s.title}</b><span className="text-xs text-slate-500">{s.text}</span></span>
              </li>
            ))}
          </ul>
          <ul className="mt-5 grid gap-4 sm:grid-cols-3">
            {ROLES.map((r) => (
              <li key={r.title}>
                <Link href={r.href} className="card lift flex items-center gap-4">
                  <span className="icon-tile"><r.icon className="h-5 w-5" aria-hidden /></span>
                  <span className="flex-1"><b className="block text-navy">{r.title}</b><span className="text-sm text-slate-500">{r.text}</span></span>
                  <ArrowRight className="h-4 w-4 text-brand" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-y border-slate-200/70 bg-white py-4" aria-label="What is included">
        <div className="marquee">
          <ul className="text-sm font-semibold text-slate-500 sm:text-base">
            {[...marquee, ...marquee].map((t, i) => <li key={i} className="whitespace-nowrap px-7" aria-hidden={i >= marquee.length || undefined}>{t}</li>)}
          </ul>
        </div>
      </section>

      <section className="section pb-0">
        <ul className="wrap grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map((f) => (
            <li key={f.label} className="card"><span className="icon-tile"><f.icon className="h-5 w-5" aria-hidden /></span><p className="mt-5 text-4xl font-bold text-navy">{f.value}</p><p className="text-sm text-slate-500">{f.label}</p></li>
          ))}
        </ul>
        <ul className="wrap mt-6 flex flex-wrap justify-center gap-2 text-xs font-semibold text-navy" aria-label="Why VidyaOS">
          {trust.map((t) => <li key={t} className="rounded-full border border-slate-200 bg-white px-4 py-2">{t}</li>)}
        </ul>
      </section>

      <section className="section">
        <div className="wrap text-center">
          <p className="eyebrow"><i aria-hidden />See it in action</p>
          <h2 className="h2">One app, three experiences</h2>
          <p className="lead mx-auto">{company.summary}</p>
          <Showcase />
        </div>
      </section>

      <section className="section pt-0">
        <div className="wrap">
          <p className="eyebrow">Features</p>
          <h2 className="h2">What does it do?</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {highlights.map((h, i) => (
              <Reveal key={h.title} delay={i * 0.05}>
                <Link href="/features" className="card lift group block h-full">
                  <span className="icon-tile"><Icon name={h.icon} className="h-5 w-5" /></span>
                  <h3 className="mt-5 text-lg">{h.title}</h3>
                  <p className="mt-2 text-sm text-slate-500">{h.text}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand">Explore <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden /></span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="section pt-0">
        <div className="wrap grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
          <div>
            <p className="eyebrow">Before and after</p>
            <h2 className="h2">What changes in your school?</h2>
            <ul className="mt-8 grid gap-4">
              {problems.map((p) => (
                <li key={p.from} className="card flex gap-4"><span className="soft-icon bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-5 w-5" aria-hidden /></span>
                  <span><span className="block text-sm text-slate-400 line-through">{p.from}</span><span className="mt-1 block font-semibold text-navy">{p.to}</span></span>
                </li>
              ))}
            </ul>
          </div>
          <div className="lg:sticky lg:top-28"><KeyFacts facts={keyFacts} /></div>
        </div>
      </section>

      <section className="section pt-0">
        <div className="wrap text-center">
          <p className="eyebrow">Simple process</p>
          <h2 className="h2">How does onboarding work?</h2>
          <p className="lead mx-auto">From first call to parents signing in, in four steps.</p>
          <ol className="relative mt-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <li aria-hidden className="absolute left-[12%] right-[12%] top-10 hidden h-px bg-gradient-to-r from-transparent via-blue-300 to-transparent lg:block" />
            {onboarding.map((s, i) => {
              const I = STEP_ICONS[i]!;
              return (
                <li key={s.title} className="relative">
                  <span className="relative mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-white text-brand shadow-[0_18px_36px_-18px_rgba(11,27,77,0.45)]">
                    <I className="h-7 w-7" aria-hidden />
                    <b className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-navy text-xs text-white">{i + 1}</b>
                  </span>
                  <h3 className="mt-5 text-lg">{s.title}</h3>
                  <p className="mx-auto mt-1 max-w-[16rem] text-sm text-slate-500">{s.text}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <section className="px-3 sm:px-6">
        <div className="night mx-auto max-w-[80rem] px-5 py-12 sm:px-12 sm:py-16">
          <p className="inline-flex rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-blue-200">Why VidyaOS</p>
          <h2 className="mt-4 max-w-2xl text-3xl text-white sm:text-5xl">Built for trust, speed and clear records</h2>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {securityPoints.slice(0, 6).map((p) => (
              <li key={p.title} className="glass"><span className="icon-tile"><ShieldCheck className="h-5 w-5" aria-hidden /></span><h3 className="mt-5 text-lg text-white">{p.title}</h3><p className="mt-2 text-sm text-blue-100/80">{p.text}</p></li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section">
        <div className="wrap text-center">
          <p className="eyebrow">Pricing</p>
          <h2 className="h2">What does it cost?</h2>
          <p className="lead mx-auto">Priced per student, GST extra. <Link className="font-semibold text-brand underline" href="/pricing">Compare the plans</Link>.</p>
          <PlanCards data={plans} />
        </div>
      </section>

      <Faq />

      <section className="px-3 pb-16 sm:px-6 sm:pb-24">
        <div className="night mx-auto grid max-w-[80rem] items-center gap-10 px-5 py-10 sm:px-12 sm:py-14 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <h2 className="text-3xl text-white sm:text-5xl">See it with your own school in mind</h2>
            <p className="mt-4 text-blue-100">Book a free demo. We will call you within 1 working day.</p>
            <div className="mt-7"><ContactButtons dark /></div>
          </div>
          <DemoForm />
        </div>
      </section>
      <JsonLd data={[softwareLd((plans?.plans ?? []).filter((p) => p.pricePaise > 0).map((p) => ({ name: p.name, priceInr: p.pricePaise / 100 }))), websiteLd(), faqLd()]} />
    </>
  );
}
