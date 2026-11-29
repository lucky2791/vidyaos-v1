import Link from 'next/link';
import { ContactButtons, Faq, JsonLd, PageHead } from '@/components/ui';
import { company, highlights } from '@/content/site';
import type { Topic } from '@/content/seo';
import { SITE_URL } from '@/lib/config';
import { faqLd } from '@/lib/seo';

export function Breadcrumbs({ items }: { items: { name: string; path: string }[] }) {
  const all = [{ name: 'Home', path: '/' }, ...items];
  return (
    <nav aria-label="Breadcrumb" className="wrap pt-5 text-sm text-slate-600">
      <ol className="flex flex-wrap gap-2">
        {all.map((c, i) => (
          <li key={c.path} className="flex gap-2">
            {i < all.length - 1 ? <><Link href={c.path} className="text-brand hover:underline">{c.name}</Link><span aria-hidden>›</span></> : <span aria-current="page">{c.name}</span>}
          </li>
        ))}
      </ol>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: all.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE_URL}${c.path === '/' ? '' : c.path}` })) }} />
    </nav>
  );
}

export function LinkGrid({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  if (!links.length) return null;
  return (
    <section className="wrap pb-10" aria-label={title}>
      <h2 className="text-xl">{title}</h2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {links.map((l) => <li key={l.href}><Link href={l.href} className="inline-block rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-navy hover:border-brand">{l.label}</Link></li>)}
      </ul>
    </section>
  );
}

export function WhatItDoes() {
  return (
    <section className="wrap section">
      <h2 className="h2">What does VidyaOS do?</h2>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {highlights.map((h) => <li key={h.title} className="card"><h3>{h.title}</h3><p className="mt-2 text-sm text-slate-600">{h.text}</p></li>)}
      </ul>
      <p className="mt-6 text-slate-600">See <Link href="/features" className="font-semibold text-brand underline">all features</Link> and <Link href="/pricing" className="font-semibold text-brand underline">pricing</Link>.</p>
    </section>
  );
}

/** One board or solution page. */
export function TopicPage({ topic, section, sectionName, others }: { topic: Topic; section: string; sectionName: string; others: Topic[] }) {
  return (
    <>
      <PageHead title={topic.title} summary={topic.intro} />
      <Breadcrumbs items={[{ name: sectionName, path: `/${section}` }, { name: topic.name, path: `/${section}/${topic.slug}` }]} />
      <section className="wrap section">
        <ul className="grid gap-4 md:grid-cols-3">
          {topic.points.map(([h, t]) => <li key={h} className="card"><h2 className="text-lg">{h}</h2><p className="mt-2 text-slate-600">{t}</p></li>)}
        </ul>
        <div className="mt-8 flex flex-wrap gap-3"><Link href="/demo" className="btn-primary">Book free demo</Link><ContactButtons /></div>
        <p className="mt-6 text-xs text-slate-500">Last updated {company.lastUpdated}</p>
      </section>
      <Faq items={topic.faq} title={`Questions about ${topic.name}`} />
      <WhatItDoes />
      <LinkGrid title={`More ${sectionName.toLowerCase()}`} links={others.filter((o) => o.slug !== topic.slug).map((o) => ({ href: `/${section}/${o.slug}`, label: o.name }))} />
      <JsonLd data={faqLd(topic.faq)} />
    </>
  );
}
