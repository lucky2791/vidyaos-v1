import Image from 'next/image';
import Link from 'next/link';
import { company, nav } from '@/content/site';
import { APP_URL } from '@/lib/config';

export function Footer() {
  return (
    <footer className="bg-navy pb-24 pt-14 text-sm text-blue-100 sm:pb-10">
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
          <p className="font-semibold text-white">Contact</p>
          <p className="mt-3"><a href={`tel:${company.phoneRaw}`} className="hover:text-white">{company.phone}</a></p>
          <p className="mt-1"><a href={company.website} className="hover:text-white">ethersoftex.org</a></p>
          <p className="mt-3"><Link href="/privacy" className="hover:text-white">Privacy</Link> · <Link href="/terms" className="hover:text-white">Terms</Link></p>
        </div>
      </div>
      <div className="wrap mt-10 border-t border-white/15 pt-5">© {new Date().getFullYear()} {company.name} · CIN {company.cin}</div>
    </footer>
  );
}
