import type { ReactNode } from 'react';
import { BellRing, CalendarCheck, IndianRupee, Monitor, Moon, ShieldCheck, Sun, WifiOff } from 'lucide-react';
import { useTheme } from '@/lib/theme';

const POINTS = [
  { icon: CalendarCheck, title: 'Attendance in seconds', text: 'Works even without internet; parents are told when a child is absent.' },
  { icon: IndianRupee, title: 'Fees without paperwork', text: 'Invoices, online payment, receipts and late-fee rules you control.' },
  { icon: BellRing, title: 'Reach every parent', text: 'Circulars and notifications with read receipts.' },
  { icon: WifiOff, title: 'One app on every device', text: 'Installable on Android, iPhone and desktop.' },
];

/** The two-column frame shared by sign-in and school registration. */
export function AuthLayout({ headline, children, wide }: { headline: string; children: ReactNode; wide?: boolean }) {
  const theme = useTheme();
  const ThemeIcon = theme.theme === 'dark' ? Moon : theme.theme === 'light' ? Sun : Monitor;
  return (
    <div className={`auth ${wide ? 'auth-wide' : ''}`}>
      <aside className="auth-art">
        <div className="row" style={{ gap: 12 }}>
          <img src="/icons/logo-mark.png" alt="" className="auth-mark" />
          <div className="auth-name">Vidya<span>OS</span></div>
        </div>
        <div>
          <h2>{headline}</h2>
          <div className="points">
            {POINTS.map((p) => (
              <div key={p.title}>
                <span className="ico"><p.icon /></span>
                <span><b>{p.title}</b><small>{p.text}</small></span>
              </div>
            ))}
          </div>
        </div>
        <div className="auth-foot"><ShieldCheck />Each school's data is kept separate. © {new Date().getFullYear()} Ethersoftex Pvt Ltd · Varanasi · Lucknow</div>
      </aside>

      <main className="auth-form">
        <button type="button" className="btn btn-ghost btn-icon auth-theme" onClick={theme.cycle} aria-label={`${theme.label}. Change theme`} title={theme.label}><ThemeIcon /></button>
        <div className="auth-card">
          <img className="logo" src="/icons/logo-full.png" alt="VidyaOS — Smart School Management System" />
          {children}
        </div>
      </main>
    </div>
  );
}
