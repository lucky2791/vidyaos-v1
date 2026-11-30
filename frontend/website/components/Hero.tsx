import { BarChart3, Bus, CalendarCheck, Check, IndianRupee, Megaphone, School, Smartphone, Sparkles, Zap } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { hero } from '@/content/site';
import { APP_URL } from '@/lib/config';
import { WatchDemo } from './WatchDemo';

const POPULAR = [
  { href: '/solutions/fee-management', label: 'Fees', icon: IndianRupee }, { href: '/solutions/attendance-app', label: 'Attendance', icon: CalendarCheck },
  { href: '/solutions/parent-app', label: 'Parent app', icon: Smartphone }, { href: '/solutions/school-circulars', label: 'Circulars', icon: Megaphone },
  { href: '/solutions/school-reports', label: 'Reports', icon: BarChart3 },
];

/** Words that take turns in the headline. The first is repeated at the end so the loop is seamless. */
const WORDS = ['Attendance', 'Fees online', 'Parent alerts', 'Report cards', 'Bus tracking'];

// Pictures of what the product tells people. The names are from the demo school.
const ALERTS = [
  { icon: IndianRupee, tone: 'bg-emerald-500', title: 'Fee received', text: 'Receipt is in the parent app', at: 'left-[-1.5rem] top-[12%]', delay: '0s' },
  { icon: Check, tone: 'grad', title: 'Aarav is present', text: 'Class 5-A · marked offline too', at: 'right-[-0.5rem] top-[-1.4rem]', delay: '1.4s' },
  { icon: Bus, tone: 'bg-amber', title: 'School bus started', text: 'Follow it on the map', at: 'left-[12%] bottom-[-1.6rem]', delay: '2.6s' },
];

export function Hero() {
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <span className="blob left-[-8rem] top-[6rem] h-80 w-80 bg-sky-300/50" />
        <span className="blob right-[-6rem] top-[-4rem] h-96 w-96 bg-violet-300/50" style={{ animationDelay: '-6s' }} />
        <span className="blob bottom-[-8rem] left-[35%] h-72 w-72 bg-pink-200/50" style={{ animationDelay: '-11s' }} />
        <span className="dots absolute inset-0" />
      </div>

      <div className="wrap relative grid grid-cols-1 items-center gap-16 pb-14 pt-8 lg:grid-cols-[1.02fr_1fr] lg:gap-10 lg:pt-14">
        <div className="min-w-0 text-center lg:text-left">
          <p className="rise inline-flex items-center gap-2.5 rounded-full border border-white bg-white/80 py-1.5 pl-2 pr-4 text-xs font-bold text-navy shadow-lg shadow-indigo-500/10">
            <span className="relative grid h-5 w-5 place-items-center"><i className="absolute h-4 w-4 animate-ping rounded-full bg-rose-400/60 motion-reduce:hidden" /><i className="h-2.5 w-2.5 rounded-full bg-rose-500" /></span>
            Made in India · Varanasi &amp; Lucknow
          </p>

          {/* No entrance animation: this is what visitors, and speed checks, wait to see. */}
          <h1 className="mt-6 text-[2.6rem] font-extrabold leading-[1.06] sm:text-[4rem]">
            Run your whole school from <span className="shimmer swoosh">one app!
              <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden><path d="M2 6Q50 0 98 5" fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round" /></svg>
            </span>
          </h1>

          <p className="rise mt-6 flex flex-wrap items-center justify-center gap-x-2 text-xl font-bold text-slate-500 sm:text-2xl lg:justify-start" style={{ animationDelay: '0.16s' }}>
            On every phone and laptop:
            <span className="sr-only">{WORDS.join(', ')}</span>
            <span aria-hidden className="rotator">
              <span>{[...WORDS, WORDS[0]!].map((w, i) => <b key={i} className="grad-text">{w}</b>)}</span>
            </span>
          </p>

          <p className="mx-auto mt-4 max-w-xl text-base text-slate-600 sm:text-lg lg:mx-0">{hero.sub}</p>

          <form action={`${APP_URL}/register`} method="get" className="glow rise mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-2xl bg-white p-2 lg:mx-0" style={{ animationDelay: '0.32s' }}>
            <School className="ml-3 h-5 w-5 flex-none text-brand" aria-hidden />
            <input name="school" aria-label="Your school's name" placeholder="Type your school's name" className="w-0 min-w-0 flex-1 bg-transparent py-2.5 text-base text-navy outline-none" maxLength={120} />
            <button type="submit" className="btn-primary sheen flex-none px-4 sm:px-7"><Zap className="h-4 w-4" aria-hidden />Get started</button>
          </form>

          <ul className="rise mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm font-semibold text-navy lg:justify-start" style={{ animationDelay: '0.38s' }}>
            {['No app store needed', 'Works offline', 'Hindi in PDFs'].map((t) => <li key={t} className="flex items-center gap-1.5"><span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-500 text-white"><Check className="h-3 w-3" aria-hidden /></span>{t}</li>)}
          </ul>

          <div className="rise mt-6 flex flex-wrap items-center justify-center gap-2 text-xs lg:justify-start" style={{ animationDelay: '0.44s' }}>
            <span className="font-semibold text-slate-500">Popular:</span>
            {POPULAR.map((p) => <Link key={p.href} href={p.href} className="lift inline-flex items-center gap-1.5 rounded-full border border-white bg-white/85 px-3.5 py-2 font-semibold text-navy shadow-sm"><p.icon className="h-3.5 w-3.5 text-brand" aria-hidden />{p.label}</Link>)}
          </div>

          {/* Not a paragraph: the video popup holds blocks of its own. */}
          <div className="mt-6 flex flex-wrap justify-center gap-3 lg:justify-start">
            <WatchDemo />
            <Link href="/demo" className="btn-light"><Sparkles className="h-4 w-4 text-brand" aria-hidden />Book free demo</Link>
            <Link href="/features" className="btn min-h-[46px] text-brand underline-offset-4 hover:underline">See features</Link>
          </div>
        </div>

        <div className="rise relative mx-auto w-full max-w-[40rem] pb-10 pr-6 sm:pr-10" style={{ animationDelay: '0.2s' }}>
          <div aria-hidden className="halo" />
          <div className="tilt relative">
            <div className="browser photo-frame">
              <div className="browser-bar" aria-hidden><i /><i /><i /><span className="ml-3 h-4 w-40 rounded-full bg-slate-200" /></div>
              <Image src="/screens/admin-dashboard.png" alt="VidyaOS admin dashboard with attendance, fee collection and defaulters" width={1440} height={900} priority sizes="(max-width: 1024px) 100vw, 600px" className="h-auto w-full" />
            </div>
          </div>
          {/* At the corner, so it covers as little of the dashboard as possible. */}
          <div className="phone-frame absolute bottom-0 right-0 w-[27%] max-w-[160px]">
            <Image src="/screens/parent-app.png" alt="VidyaOS parent app on a phone" width={390} height={844} priority sizes="160px" className="h-auto w-full" />
          </div>
          {ALERTS.map((a) => (
            <div key={a.title} aria-hidden className={`float-card ${a.at}`} style={{ animationDelay: a.delay }}>
              <span className={`grid h-9 w-9 flex-none place-items-center rounded-xl text-white ${a.tone}`}><a.icon className="h-4 w-4" /></span>
              <span className="leading-tight"><b className="block text-[13px] text-navy">{a.title}</b><span className="text-[11px] text-slate-500">{a.text}</span></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
