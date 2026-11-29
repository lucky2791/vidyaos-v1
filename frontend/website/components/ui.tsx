import * as Icons from 'lucide-react';
import type { ReactNode } from 'react';
import { FaqList } from './FaqList';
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
    <section className="wash -mt-24 pt-24">
      <div className="wrap py-12 text-center sm:py-16">
        <h1 className="mx-auto max-w-3xl text-3xl leading-tight sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-slate-600 sm:text-lg">{summary}</p>
        {children}
      </div>
    </section>
  );
}

export function Faq({ items = allFaq, title = 'Frequently asked questions' }: { items?: { q: string; a: string }[]; title?: string }) {
  return (
    <section className="section relative overflow-hidden" aria-labelledby="faq-title">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(40%_50%_at_0%_20%,#dbeafe_0%,transparent_70%),radial-gradient(35%_50%_at_100%_80%,#ede9fe_0%,transparent_70%)]" />
      <div className="wrap relative grid items-start gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-14">
        <div className="max-lg:contents lg:sticky lg:top-28">
          <div className="order-1">
          <p className="eyebrow"><i aria-hidden />FAQ</p>
          <h2 id="faq-title" className="h2">{title}</h2>
          <p className="mt-4 text-slate-500">Short, straight answers. Anything missing, just ask us.</p>
          </div>
          <div className="night order-3 p-6 lg:mt-8" style={{ borderRadius: '1.75rem' }}>
            <span className="icon-tile"><Icons.Headphones className="h-5 w-5" aria-hidden /></span>
            <p className="mt-4 text-lg font-bold text-white">Still have a question?</p>
            <p className="mt-1 text-sm text-blue-100/80">Talk to our team by phone or WhatsApp.</p>
            <div className="mt-5 grid gap-2">
              <a className="btn bg-white text-navy hover:bg-blue-50" href={whatsappLink()} target="_blank" rel="noopener noreferrer"><Icons.MessageCircle className="h-4 w-4 text-ok" aria-hidden />Chat on WhatsApp</a>
              <a className="btn-ghost-dark" href={`tel:${company.phoneRaw}`}><Icons.Phone className="h-4 w-4" aria-hidden />{company.phone}</a>
            </div>
          </div>
        </div>
        <div className="order-2 min-w-0"><FaqList items={items} /></div>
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
