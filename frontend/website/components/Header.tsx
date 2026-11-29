'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GraduationCap, LogIn, Menu, MessageCircle, Phone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { company, nav, whatsappLink } from '@/content/site';
import { APP_URL } from '@/lib/config';

export function Header() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  const links = [{ href: '/', label: 'Home' }, ...nav];
  return (
    <>
      <div className="hidden bg-[#eef1ff] text-xs text-slate-600 sm:block">
        <div className="wrap flex items-center justify-between gap-4 py-2">
          <p className="flex items-center gap-2"><GraduationCap className="h-4 w-4 text-brand" aria-hidden /><b className="text-navy">School management software made in India</b></p>
          <p className="flex items-center gap-4">
            <a href={`tel:${company.phoneRaw}`} className="flex items-center gap-1.5 hover:text-brand"><Phone className="h-3.5 w-3.5" aria-hidden />{company.phone}</a>
            <a href={whatsappLink()} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 hover:text-brand"><MessageCircle className="h-3.5 w-3.5" aria-hidden />WhatsApp</a>
          </p>
        </div>
      </div>
      <header className="sticky top-0 z-40 bg-gradient-to-b from-[#eef1ff] to-transparent px-3 py-2 sm:px-6">
        <div className="mx-auto max-w-[80rem] rounded-3xl border border-white bg-white/90 shadow-[0_14px_34px_-18px_rgba(11,27,77,0.35)] backdrop-blur-xl">
          <div className="flex h-16 items-center justify-between gap-3 px-4">
            <Link href="/" aria-label={`${company.product} home`}><Image src="/logo-vidyaos.png" alt={company.productLong} width={96} height={56} priority className="h-11 w-auto" /></Link>
            <nav aria-label="Main" className="hidden items-center gap-1 text-sm font-semibold lg:flex">
              {links.map((n) => (
                <Link key={n.href} href={n.href} aria-current={path === n.href ? 'page' : undefined}
                  className={`rounded-xl px-3.5 py-2.5 transition ${path === n.href ? 'grad text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-navy'}`}>{n.label}</Link>
              ))}
            </nav>
            <div className="flex items-center gap-2">
              <a href={`${APP_URL}/register`} className="hidden px-2 text-sm font-semibold text-slate-600 hover:text-brand xl:inline">Register school</a>
              <a href={`${APP_URL}/login`} className="btn-primary px-5"><LogIn className="h-4 w-4" aria-hidden />Login</a>
              <button type="button" className="btn-light px-3 lg:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
            </div>
          </div>
          {open && (
            <nav aria-label="Mobile" className="grid border-t border-slate-100 p-3 lg:hidden">
              {links.map((n) => <Link key={n.href} href={n.href} className="rounded-xl px-3 py-3 font-semibold text-navy hover:bg-slate-50">{n.label}</Link>)}
              <Link href="/demo" className="rounded-xl px-3 py-3 font-semibold text-navy hover:bg-slate-50">Book free demo</Link>
              <a href={`${APP_URL}/register`} className="rounded-xl px-3 py-3 font-semibold text-navy hover:bg-slate-50">Register your school</a>
            </nav>
          )}
        </div>
      </header>
    </>
  );
}

/** Phones: a bottom bar with Call and WhatsApp always within reach, and the demo in the middle. */
export function MobileBar() {
  const item = 'flex flex-col items-center justify-end gap-1 pb-2 text-[11px] font-semibold text-slate-500';
  return (
    <nav aria-label="Quick actions" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-[1fr_1fr_84px_1fr_1fr] pb-[env(safe-area-inset-bottom)] sm:hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 flex drop-shadow-[0_-6px_14px_rgba(11,27,77,0.14)]">
        <i className="-mr-px flex-1 rounded-tl-3xl bg-white" />
        <svg viewBox="0 0 120 64" preserveAspectRatio="none" className="h-full w-[120px] flex-none fill-white"><path d="M0 0H8C26 0 26 42 60 42S94 0 112 0H120V64H0Z" /></svg>
        <i className="-ml-px flex-1 rounded-tr-3xl bg-white" />
      </div>
      <Link href="/" className={`relative h-16 ${item} !text-brand`}><GraduationCap className="h-5 w-5" aria-hidden />Home</Link>
      <a href={`tel:${company.phoneRaw}`} className={`relative h-16 ${item}`}><Phone className="h-5 w-5" aria-hidden />Call</a>
      <div className="relative flex h-16 flex-col items-center justify-end pb-2">
        <Link href="/demo" aria-label="Book free demo" className="grad absolute -top-6 grid h-14 w-14 place-items-center rounded-full text-white shadow-xl shadow-indigo-500/40"><MessageCircle className="h-6 w-6" aria-hidden /></Link>
        <span className="text-[11px] font-semibold text-slate-500" aria-hidden>Demo</span>
      </div>
      <a href={whatsappLink()} target="_blank" rel="noopener noreferrer" className={`relative h-16 ${item}`}><MessageCircle className="h-5 w-5 text-ok" aria-hidden />WhatsApp</a>
      <a href={`${APP_URL}/login`} className={`relative h-16 ${item}`}><LogIn className="h-5 w-5" aria-hidden />Login</a>
    </nav>
  );
}
