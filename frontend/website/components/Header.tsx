'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, MessageCircle, Phone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { company, nav, whatsappLink } from '@/content/site';
import { APP_URL } from '@/lib/config';

export function Header() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur-xl">
      <div className="wrap flex h-16 items-center justify-between gap-4">
        <Link href="/" aria-label={`${company.product} home`}><Image src="/logo-vidyaos.png" alt={company.productLong} width={96} height={56} priority className="h-11 w-auto" /></Link>
        <nav aria-label="Main" className="hidden items-center gap-1 text-sm font-medium lg:flex">
          {nav.map((n) => <Link key={n.href} href={n.href} aria-current={path === n.href ? 'page' : undefined} className={`rounded-full px-3 py-2 transition ${path === n.href ? 'bg-blue-50 text-brand' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'}`}>{n.label}</Link>)}
        </nav>
        <div className="flex items-center gap-2">
          <a href={`${APP_URL}/login`} className="hidden px-3 text-sm font-semibold text-navy sm:inline">Login</a>
          <Link href="/demo" className="btn-primary">Book free demo</Link>
          <button type="button" className="btn-light px-3 lg:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
      </div>
      {open && (
        <nav aria-label="Mobile" className="border-t border-slate-200 bg-white lg:hidden">
          <div className="wrap grid py-2">
            {nav.map((n) => <Link key={n.href} href={n.href} className="py-3 font-medium text-navy">{n.label}</Link>)}
            <a href={`${APP_URL}/login`} className="py-3 font-medium text-navy">Login</a>
          </div>
        </nav>
      )}
    </header>
  );
}

/** Phones always have Call and WhatsApp within reach. */
export function MobileBar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 gap-2 border-t border-slate-200 bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:hidden">
      <a className="btn-light" href={`tel:${company.phoneRaw}`}><Phone className="h-4 w-4" aria-hidden />Call</a>
      <a className="btn bg-ok text-white" href={whatsappLink()} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a>
    </div>
  );
}
