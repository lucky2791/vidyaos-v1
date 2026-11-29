import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Download, LayoutGrid, LogOut, Monitor, Moon, Search, Sun, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useInstallPrompt } from '@/lib/hooks';
import { Avatar } from '@/ui';
import { navFor, tabsFor, type NavItem } from './nav';
import { useTheme } from '@/lib/theme';

type Badges = { notifications: number; circulars: number };

const countOf = (item: NavItem, badges: Badges) => (item.badge ? badges[item.badge] : 0);
const Count = ({ n }: { n: number }) => (n > 0 ? <span className="count">{n > 9 ? '9+' : n}</span> : null);

/** Tile colours, repeated in order so neighbours never look the same. */
const TONES = ['#2d5bff', '#0e9f6e', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#dc2626', '#4f46e5'];

/**
 * The phone's bottom bar: two tabs, a raised menu button in a notch, two more tabs.
 * The button opens a launcher with every screen the person may use.
 */
export function MobileTabs({ badges }: { badges: Badges }) {
  const auth = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const tabs = tabsFor(auth);
  const active = tabs.slice().sort((a, b) => b.to.length - a.to.length).find((t) => (t.to === '/' ? pathname === '/' : pathname.startsWith(t.to)));
  useEffect(() => { setOpen(false); }, [pathname]);

  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  // Unread items that have no tab of their own are shown as a dot on the menu button.
  const hidden = navFor(auth).filter((i) => i.badge && !tabs.some((t) => t.to === i.to)).reduce((sum, i) => sum + countOf(i, badges), 0);

  const tab = (t: NavItem) => (
    <Link key={t.to} to={t.to} onClick={() => setOpen(false)} className={`m-tab ${!open && active?.to === t.to ? 'active' : ''}`} aria-current={active?.to === t.to ? 'page' : undefined}>
      <span className="ic"><t.icon /><Count n={countOf(t, badges)} /></span>
      <span className="lbl">{t.label}</span>
    </Link>
  );

  return (
    <>
      {open && <Launcher badges={badges} onClose={close} />}
      <nav className="m-tabs" aria-label="Main">
        <div className="m-tabs-bg" aria-hidden="true">
          <i className="l" />
          <svg viewBox="0 0 120 64" preserveAspectRatio="none"><path d="M0 0H8C26 0 26 42 60 42S94 0 112 0H120V64H0Z" /></svg>
          <i className="r" />
        </div>
        {tabs.slice(0, 2).map(tab)}
        <div className="m-menu-slot">
          <button ref={button} type="button" className={`m-menu-btn ${open ? 'open' : ''}`} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? <X /> : <LayoutGrid />}
            {!open && hidden > 0 && <span className="dot" />}
          </button>
          <span className="lbl" aria-hidden="true">Menu</span>
        </div>
        {tabs.slice(2, 4).map(tab)}
      </nav>
    </>
  );
}

function Launcher({ badges, onClose }: { badges: Badges; onClose: () => void }) {
  const auth = useAuth();
  const install = useInstallPrompt();
  const theme = useTheme();
  const ThemeIcon = theme.theme === 'dark' ? Moon : theme.theme === 'light' ? Sun : Monitor;
  const { pathname } = useLocation();
  const [q, setQ] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const items = navFor(auth).filter((i) => i.to !== '/account');
  const shown = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before; };
    // Runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups: { name: string; items: NavItem[] }[] = [];
  for (const i of shown) {
    const name = i.group ?? '';
    const found = groups.find((g) => g.name === name);
    if (found) found.items.push(i); else groups.push({ name, items: [i] });
  }

  return createPortal(
    <div className="m-menu-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="m-menu" role="dialog" aria-label="Menu" ref={panel} tabIndex={-1}>
        <Link to="/account" className="m-menu-me" onClick={onClose}>
          <Avatar size="lg" name={auth.me!.user.name} />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="bold ellipsis" style={{ display: 'block' }}>{auth.me!.user.name}</span>
            <span className="tiny muted ellipsis" style={{ display: 'block' }}>{auth.me!.role.name}{auth.me!.school ? ` · ${auth.me!.school.name}` : ''}</span>
          </span>
          <ChevronRight />
        </Link>
        {items.length > 12 && (
          <label className="m-menu-search">
            <Search />
            <input aria-label="Search menu" placeholder="Search menu" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        )}
        <div className="m-menu-scroll">
          {groups.map((g) => (
            <section key={g.name || 'all'}>
              {g.name && <h3>{g.name}</h3>}
              <div className="m-menu-grid">
                {g.items.map((i) => (
                  <Link key={i.to} to={i.to} onClick={onClose} className="m-tile" aria-current={pathname === i.to ? 'page' : undefined}
                    style={{ ['--tone' as string]: TONES[items.indexOf(i) % TONES.length] }}>
                    <span className="ic"><i.icon /><Count n={countOf(i, badges)} /></span>
                    <span className="lbl">{i.label}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
          {shown.length === 0 && <p className="small muted center">Nothing matches “{q}”.</p>}
        </div>
        <div className="m-menu-foot">
          {install.available && <button type="button" onClick={() => install.prompt()}><Download />Install app</button>}
          <button type="button" onClick={theme.cycle}><ThemeIcon />{theme.label.replace(' theme', '')}</button>
          <button type="button" className="out" onClick={() => auth.logout()}><LogOut />Sign out</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
