import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bell, ChevronDown, ChevronsLeft, ChevronsRight, CloudOff, Command, Download, LogOut, Monitor, Moon, RefreshCw, Search, Sun, User, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { useClickOutside, useDebounced, useInstallPrompt, useIsMobile, useOnline, useOutbox } from '@/lib/hooks';
import { flushOutbox } from '@/lib/outbox';
import { fullName } from '@/lib/format';
import { Avatar, Button, useToast } from '@/ui';
import { navFor, type NavItem } from './nav';
import { MobileTabs } from './MobileTabs';
import { CommandPalette } from './CommandPalette';
import { useTheme } from '@/lib/theme';
import { useSwUpdate } from '@/sw-register';
import { fmtDate } from '@/lib/format';
import { useSchoolLogo } from '@/lib/logo';

/** Unread counts shown on nav badges (circulars + notifications). */
function useBadges(enabled: boolean) {
  const n = useApi<{ unread: number }>(['notifications', 'count'], enabled ? '/notifications' : null, { pageSize: 1 }, { refetchInterval: 60_000 });
  const c = useApi<{ unread: number }>(['circulars', 'count'], enabled ? '/circulars' : null, { pageSize: 1 }, { refetchInterval: 120_000 });
  return { notifications: n.data?.unread ?? 0, circulars: c.data?.unread ?? 0 };
}

/** Offline banner, pending-sync counter and "new version" prompt — shared by both shells. */
function SyncBar() {
  const online = useOnline();
  const ops = useOutbox();
  const toast = useToast();
  const qc = useQueryClient();
  const { needRefresh, update } = useSwUpdate();

  useEffect(() => {
    if (!online || ops.length === 0) return;
    flushOutbox().then(({ sent, failed }) => {
      if (sent) { toast.ok(`${sent} offline change${sent > 1 ? 's' : ''} synced`); void qc.invalidateQueries(); }
      if (failed) toast.error(`${failed} offline change${failed > 1 ? 's were' : ' was'} rejected by the server`);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, ops.length]);

  if (needRefresh) {
    return <div className="banner-offline" style={{ background: 'var(--brand)' }}><RefreshCw />A new version of VidyaOS is ready.<button className="btn btn-sm" style={{ height: 26 }} onClick={update}>Update now</button></div>;
  }
  if (!online) return <div className="banner-offline" role="status"><CloudOff />Offline — showing saved data{ops.length ? ` · ${ops.length} change${ops.length > 1 ? 's' : ''} waiting to sync` : ''}</div>;
  if (ops.length) return <div className="banner-offline" role="status"><RefreshCw className="spin" />Syncing {ops.length} offline change{ops.length > 1 ? 's' : ''}…</div>;
  return <PlanBanner />;
}

/** Tells staff when the school's plan is ending or has ended. Parents are not shown it. */
function PlanBanner() {
  const { me, can, isParent } = useAuth();
  const sub = me?.subscription;
  const planFine = !sub || sub.state === 'active' || (sub.state === 'expiring' && !can('settings.write'));
  if (planFine && !isParent && me?.paymentSetupPending && can('settings.write')) {
    return (
      <div className="banner-offline" role="status" style={{ background: 'var(--brand)' }}>
        Connect your Razorpay account so parents can pay fees online.
        <Link to="/settings?tab=payments" className="btn btn-sm" style={{ height: 26 }}>Connect</Link>
      </div>
    );
  }
  if (planFine || !sub || isParent) return null;
  const text = sub.state === 'read_only' ? 'The VidyaOS plan has ended: read-only until it is renewed.'
    : sub.state === 'past_due' ? `The plan needs renewing. Read-only from ${fmtDate(sub.readOnlyFrom!)}.`
    : `The plan ends on ${fmtDate(sub.paidUntil!)}.`;
  return (
    <div className="banner-offline" role="status" style={sub.state === 'read_only' ? { background: 'var(--bad)' } : undefined}>
      {text}{can('settings.write') && <Link to="/subscription" className="btn btn-sm" style={{ height: 26 }}>Renew</Link>}
    </div>
  );
}

function GlobalSearch() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const dq = useDebounced(q, 250);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const res = useApi<any>(['search', dq], can('students.read') && dq.length >= 2 ? '/students' : null, { q: dq, pageSize: 6, sort: 'name' });
  const items: any[] = res.data?.items ?? [];
  if (!can('students.read')) return <div className="grow" />;
  const go = (id: string) => { setOpen(false); setQ(''); navigate(`/students/${id}`); };
  return (
    <div className="search" ref={ref}>
      <div className="input-icon">
        <Search />
        <input className="input" placeholder="Search students by name, admission no. or parent phone" value={q} aria-label="Search students"
          onChange={(e) => { setQ(e.target.value); setOpen(true); setFocus(0); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setFocus((f) => Math.min(items.length - 1, f + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setFocus((f) => Math.max(0, f - 1)); }
            if (e.key === 'Enter' && items[focus]) go(items[focus].id);
            if (e.key === 'Escape') setOpen(false);
          }} />
      </div>
      {open && dq.length >= 2 && (
        <div className="search-results">
          {items.length === 0 && <div className="small muted" style={{ padding: 12 }}>{res.isFetching ? 'Searching…' : 'No students found'}</div>}
          {items.map((s, i) => (
            <a key={s.id} href={`/students/${s.id}`} className={i === focus ? 'focused' : ''} onClick={(e) => { e.preventDefault(); go(s.id); }}>
              <Avatar size="sm" name={fullName(s)} />
              <div className="grow"><div className="bold">{fullName(s)}</div><div className="tiny muted">{s.className}-{s.sectionName} · {s.admissionNo}</div></div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const install = useInstallPrompt();
  if (!me) return null;
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn btn-ghost" style={{ height: 44, padding: '0 6px 0 4px' }} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={me.user.name} />
        <span className="col" style={{ gap: 0, alignItems: 'flex-start', lineHeight: 1.2 }}>
          <span className="bold small" style={{ color: 'var(--text)' }}>{me.user.name}</span>
          <span className="tiny muted">{me.role.name}</span>
        </span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <Link to="/account" onClick={() => setOpen(false)}><User />My account</Link>
          {install.available && <button onClick={() => install.prompt()}><Download />Install app</button>}
          <button onClick={() => logout()}><LogOut />Sign out</button>
        </div>
      )}
    </div>
  );
}

export function DesktopShell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const items = navFor(auth);
  const badges = useBadges(!auth.isPlatform);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('vos.sidebar') === 'collapsed');
  const groups = useMemo(() => {
    const out: { group: string; items: NavItem[] }[] = [];
    for (const i of items) {
      const g = i.group ?? '';
      const last = out[out.length - 1];
      if (last && last.group === g) last.items.push(i); else out.push({ group: g, items: [i] });
    }
    return out;
  }, [items]);
  const toggle = () => { setCollapsed((c) => { localStorage.setItem('vos.sidebar', c ? 'open' : 'collapsed'); return !c; }); };
  const [shut, setShut] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('vos.sidebar.shut') ?? '[]'); } catch { return []; } });
  const toggleGroup = (g: string) => setShut((list) => {
    const next = list.includes(g) ? list.filter((x) => x !== g) : [...list, g];
    localStorage.setItem('vos.sidebar.shut', JSON.stringify(next));
    return next;
  });
  const [palette, setPalette] = useState(false);
  const theme = useTheme();
  const ThemeIcon = theme.theme === 'dark' ? Moon : theme.theme === 'light' ? Sun : Monitor;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`d-shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar">
        {auth.me?.school ? (
          <>
            <div className="sb-brand sb-brand-school">
              <SchoolMark />
              <div className="t" title={auth.me.school.name}>{auth.me.school.name}</div>
            </div>
            <div className="sb-school">
              <div className="tiny muted">{[auth.me.school.board, auth.me.school.city].filter(Boolean).join(' · ')}</div>
              <div className="tiny muted">Powered by VidyaOS</div>
            </div>
          </>
        ) : (
          <div className="sb-brand">
            <img src="/icons/logo-mark.png" alt="" />
            <div className="t">Vidya<span>OS</span></div>
          </div>
        )}
        <nav className="sb-nav" aria-label="Main navigation">
          {groups.map((g) => (
            <div key={g.group || 'main'}>
              {g.group && <button type="button" className="sb-group" aria-expanded={!shut.includes(g.group)} onClick={() => toggleGroup(g.group)}>{g.group}<ChevronDown /></button>}
              {/* A closed group still shows when the sidebar is only icons, so nothing is unreachable. */}
              {(collapsed || !shut.includes(g.group)) && g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/home' || i.to === '/fees'} className={({ isActive }) => `sb-link ${isActive ? 'active' : ''}`} title={i.label}>
                  <i.icon /><span className="lbl">{i.label}</span>
                  {i.badge && badges[i.badge] > 0 && <span className="count">{badges[i.badge] > 99 ? '99+' : badges[i.badge]}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sb-foot">
          <button className="sb-link" style={{ width: '100%', border: 0, background: 'none', cursor: 'pointer' }} onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight /> : <ChevronsLeft />}<span className="lbl">Collapse</span>
          </button>
        </div>
      </aside>
      <div className="d-main">
        <SyncBar />
        <header className="topbar">
          {auth.isParent || auth.isPlatform ? <div className="grow" /> : <GlobalSearch />}
          <div className="grow" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPalette(true)} aria-label="Go to a screen (Ctrl+K)" title="Go to a screen">
            <Command /><span className="kbd">Ctrl K</span>
          </button>
          <button type="button" className="btn btn-ghost btn-icon" onClick={theme.cycle} aria-label={`${theme.label}. Change theme`} title={theme.label}><ThemeIcon /></button>
          {!auth.isPlatform && (
            <Link to="/notifications" className="btn btn-ghost btn-icon" aria-label={`Notifications (${badges.notifications} unread)`} style={{ position: 'relative' }}>
              <Bell />
              {badges.notifications > 0 && <span className="count" style={{ position: 'absolute', top: 4, right: 4, background: 'var(--bad)', color: '#fff', fontSize: 10, fontWeight: 700, borderRadius: 99, padding: '0 5px' }}>{badges.notifications}</span>}
            </Link>
          )}
          <UserMenu />
        </header>
        <main className="d-content" id="main">{children}</main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

/** The school's logo, or its initials on the school colour. */
function SchoolMark() {
  const { me } = useAuth();
  const logo = useSchoolLogo();
  if (logo) return <img className="school-mark" src={logo} alt="" />;
  const initials = (me?.school?.name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <span className="school-mark initials" aria-hidden>{initials}</span>;
}

export function MobileShell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const badges = useBadges(!auth.isPlatform);
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="m-shell">
      <SyncBar />
      {pathname === '/home' && auth.me?.school && (
        <div className="m-school">
          <SchoolMark />
          <div className="t">{auth.me.school.name}</div>
        </div>
      )}
      {children}
      <MobileTabs badges={badges} />
    </div>
  );
}

/** Mobile screen header: large title, optional back button and actions. */
export function MobileHeader({ title, back, actions }: { title: ReactNode; back?: boolean | string; actions?: ReactNode }) {
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 4);
    window.addEventListener('scroll', h, { passive: true });
    return () => window.removeEventListener('scroll', h);
  }, []);
  return (
    <header className={`m-header ${scrolled ? 'scrolled' : ''}`}>
      {back && <Button variant="ghost" iconOnly className="back" aria-label="Back" icon={<ArrowLeft />} onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))} />}
      <h1 className="grow ellipsis">{title}</h1>
      {actions}
    </header>
  );
}

/**
 * A page that adapts to both shells: on desktop it renders a page header,
 * on mobile an app-style header + padded content.
 */
export function Page({ title, sub, actions, mobileActions, back, crumbs, children }: {
  title: ReactNode; sub?: ReactNode; actions?: ReactNode; mobileActions?: ReactNode; back?: boolean | string; crumbs?: ReactNode; children: ReactNode;
}) {
  const mobile = useIsMobile();
  if (mobile) {
    return (
      <>
        <MobileHeader title={title} back={back} actions={mobileActions} />
        <div className="m-content">
          {sub && <div className="small muted" style={{ margin: '-4px 2px 12px' }}>{sub}</div>}
          {actions && !mobileActions && <div className="row-wrap" style={{ marginBottom: 12 }}>{actions}</div>}
          {children}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="page-h">
        <div>{crumbs && <div className="crumbs">{crumbs}</div>}<h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
        {actions && <div className="row-wrap">{actions}</div>}
      </div>
      {children}
    </>
  );
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  return <Button variant="ghost" iconOnly aria-label="Close" icon={<X />} onClick={onClick} />;
}
