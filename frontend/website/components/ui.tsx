import * as Icons from 'lucide-react';
import type { ReactNode } from 'react';
import { faq as allFaq, whatsappLink, company } from '@/content/site';

export function Icon({ name, className }: { name: string; className?: string }) {
  const C = (Icons as unknown as Record<string, Icons.LucideIcon>)[name] ?? Icons.Check;
  return <C className={className} aria-hidden />;
}

export const JsonLd = ({ data }: { data: unknown }) => (
  // "<" is escaped so no text can close the script tag.
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
);

export function PageHead({ title, summary, children }: { title: string; summary: string; children?: ReactNode }) {
  return (
    <section className="hero-bg text-white">
      <div className="wrap py-16 text-center sm:py-24">
        <h1 className="mx-auto max-w-3xl text-3xl text-white sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-blue-100 sm:text-lg">{summary}</p>
        {children}
      </div>
    </section>
  );
}

export function Faq({ items = allFaq, title = 'Frequently asked questions' }: { items?: { q: string; a: string }[]; title?: string }) {
  return (
    <section className="section" aria-labelledby="faq-title">
      <div className="wrap grid gap-10 lg:grid-cols-[1fr_1.7fr]">
        <div>
          <p className="eyebrow">FAQ</p>
          <h2 id="faq-title" className="h2 mt-3">{title}</h2>
          <p className="mt-4 text-slate-600">Something else? Call or WhatsApp us.</p>
          <div className="mt-5"><ContactButtons /></div>
        </div>
        <div className="grid content-start gap-3">
          {items.map((f) => (
            <details key={f.q} className="group rounded-2xl border border-slate-200 bg-white p-5 open:border-brand/40 open:shadow-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-navy">
                {f.q}<Icons.ChevronDown className="h-5 w-5 flex-none text-brand transition group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-3 text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function KeyFacts({ facts }: { facts: [string, string][] }) {
  return (
    <aside className="card" aria-label="Key facts">
      <h2 className="text-lg">Key facts</h2>
      <dl className="mt-4 grid gap-3 text-sm">
        {facts.map(([k, v]) => <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3"><dt className="font-semibold text-slate-500">{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="mt-4 text-xs text-slate-500">Last updated {company.lastUpdated}</p>
    </aside>
  );
}

export function ContactButtons({ dark }: { dark?: boolean }) {
  return (
    <div className="flex flex-wrap gap-3">
      <a className={dark ? 'btn-ghost-dark' : 'btn-light'} href={`tel:${company.phoneRaw}`}><Icons.Phone className="h-4 w-4" aria-hidden />{company.phone}</a>
      <a className={dark ? 'btn-ghost-dark' : 'btn-light'} href={whatsappLink()} target="_blank" rel="noopener noreferrer"><Icons.MessageCircle className="h-4 w-4" aria-hidden />Chat on WhatsApp</a>
    </div>
  );
}
