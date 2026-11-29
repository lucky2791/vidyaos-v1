'use client';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { company, whatsappLink } from '@/content/site';
import { APP_URL } from '@/lib/config';
import type { Plans } from '@/lib/plans';

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function PlanCards({ data }: { data: Plans | null }) {
  const [cycle, setCycle] = useState<'yearly' | 'monthly'>('yearly');
  if (!data) {
    return <p className="card mt-8">Prices could not be loaded just now. Call or WhatsApp <a className="font-semibold text-brand" href={`tel:${company.phoneRaw}`}>{company.phone}</a> for current prices.</p>;
  }
  return (
    <div className="mt-8">
      <div role="group" aria-label="Billing period" className="inline-flex rounded-full bg-slate-100 p-1 text-sm font-semibold">
        {(['yearly', 'monthly'] as const).map((c) => (
          <button key={c} type="button" aria-pressed={cycle === c} onClick={() => setCycle(c)} className={`rounded-full px-4 py-2 ${cycle === c ? 'bg-white text-navy shadow' : 'text-slate-600'}`}>
            {c === 'yearly' ? 'Yearly · 2 months free' : 'Monthly'}
          </button>
        ))}
      </div>
      <div className="mt-8 grid gap-5 text-left md:grid-cols-2 lg:grid-cols-4">
        {data.plans.map((p) => {
          // A month is a tenth of the year, so a year paid at once gives two months free.
          const price = p.pricePaise ? (cycle === 'yearly' ? p.pricePaise : p.pricePaise / 10) : 0;
          const online = p.pricePaise ? data.onlinePurchase : p.selfServe && p.trialDays > 0;
          return (
            <article key={p.key} className={`card lift flex flex-col ${p.popular ? 'border-brand ring-2 ring-brand/40 shadow-2xl lg:-mt-3' : ''}`}>
              {p.popular && <span className="mb-2 self-start rounded-full bg-amber px-3 py-1 text-xs font-bold text-navy">Most popular</span>}
              <h3 className="text-lg">{p.name}</h3>
              <p className="mt-1 text-sm text-slate-600">{p.tagline}</p>
              <p className="mt-4 text-3xl font-extrabold text-navy">{price ? inr(price) : p.trialDays ? 'Free' : 'Contact us'}</p>
              <p className="text-xs text-slate-500">
                {price ? `per student / ${cycle === 'yearly' ? 'year' : 'month'}, GST ${data.gstPercent}% extra` : p.trialDays ? `for ${p.trialDays} days` : 'Price on request'}
                {price && p.minYearlyPaise ? ` · minimum ${inr(cycle === 'yearly' ? p.minYearlyPaise : p.minYearlyPaise / 10)}` : ''}
              </p>
              <ul className="mt-4 grid flex-1 content-start gap-2 text-sm">
                {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-none text-ok" aria-hidden />{f}</li>)}
              </ul>
              {online
                ? <a className={`mt-5 ${p.popular ? 'btn-primary' : 'btn-light'}`} href={`${APP_URL}/register?plan=${p.key}&cycle=${cycle}`}>{price ? 'Buy now' : 'Start free'}</a>
                : <Link className="btn-light mt-5" href={`/demo?plan=${p.key}`}>Book a demo</Link>}
            </article>
          );
        })}
        <article className="card flex flex-col">
          <h3 className="text-lg">Enterprise / Franchise</h3>
          <p className="mt-1 text-sm text-slate-600">For school groups</p>
          <p className="mt-4 text-3xl font-extrabold text-navy">Contact us</p>
          <ul className="mt-4 grid flex-1 content-start gap-2 text-sm">
            {['Many schools', 'A separate secure account per school', 'Central onboarding by our team', 'Custom integrations on request'].map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 flex-none text-ok" aria-hidden />{f}</li>)}
          </ul>
          <a className="btn-light mt-5" href={whatsappLink('Hello, we run more than one school and would like to know about VidyaOS.')} target="_blank" rel="noopener noreferrer">Talk to us</a>
        </article>
      </div>
    </div>
  );
}
