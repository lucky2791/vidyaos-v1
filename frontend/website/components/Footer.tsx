import Image from 'next/image';
import Link from 'next/link';
import { company, nav } from '@/content/site';
import { APP_URL } from '@/lib/config';
import { BOARDS, POPULAR_CITIES, SOLUTIONS, STATES } from '@/content/seo';

const place = '/school-management-software';
const hubs = [
  { title: 'Solutions', links: SOLUTIONS.map((s) => ({ href: `/solutions/${s.slug}`, label: s.name })) },
  { title: 'Popular cities', links: POPULAR_CITIES.map((c) => ({ href: `${place}/${c.slug}`, label: c.name })) },
  { title: 'By board', links: BOARDS.map((b) => ({ href: `/boards/${b.slug}`, label: b.name })) },
  { title: 'By state', links: [...STATES.filter((s) => !s.ut).map((s) => ({ href: `${place}/${s.slug}`, label: s.name })), { href: place, label: 'All places' }] },
];

export function Footer() {
  return (
    <footer className="bg-[#070d2b] pb-28 pt-14 text-sm text-blue-100/80 sm:pb-10">
      <div className="wrap grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="inline-block rounded-xl bg-white p-2"><Image src="/logo-vidyaos.png" alt={company.productLong} width={110} height={64} className="h-12 w-auto" /></span>
          <p className="mt-3">{company.tagline}</p>
        </div>
        <nav aria-label="Footer">
          <p className="font-semibold text-white">Product</p>
          <ul className="mt-3 grid gap-2">
            {nav.map((n) => <li key={n.href}><Link href={n.href} className="hover:text-white">{n.label}</Link></li>)}
            <li><Link href="/demo" className="hover:text-white">Book free demo</Link></li>
            <li><a href={`${APP_URL}/register`} className="hover:text-white">Register your school</a></li>
          </ul>
        </nav>
        <div>
          <p className="font-semibold text-white">Offices</p>
          <ul className="mt-3 grid gap-2">{company.offices.map((o) => <li key={o.city}>{o.area}, {o.region}</li>)}</ul>
        </div>
        <div>
          <span className="mb-3 inline-block rounded-lg bg-white p-2"><Image src="/logo-ethersoftex.png" alt={company.name} width={150} height={30} className="h-7 w-auto" /></span>
          <p className="font-semibold text-white">Contact</p>
          <p className="mt-3"><a href={`tel:${company.phoneRaw}`} className="hover:text-white">{company.phone}</a></p>
          <p className="mt-1"><a href={company.website} className="hover:text-white">ethersoftex.org</a></p>
          <p className="mt-3"><Link href="/privacy" className="hover:text-white">Privacy</Link> · <Link href="/terms" className="hover:text-white">Terms</Link></p>
        </div>
      </div>
      <div className="wrap mt-10 grid gap-6 border-t border-white/15 pt-8">
        {hubs.map((hub) => (
          <nav key={hub.title} aria-label={hub.title}>
            <p className="font-semibold text-white">{hub.title}</p>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {hub.links.map((l) => <li key={l.href}><Link href={l.href} className="hover:text-white">{l.label}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>
      <div className="wrap mt-8 border-t border-white/15 pt-5">© {new Date().getFullYear()} {company.name} · CIN {company.cin}</div>
    </footer>
  );
}
