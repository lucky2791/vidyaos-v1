import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useApi } from '@/lib/query';
import { useTheme } from '@/lib/theme';

const POINTS = ['Attendance that works offline', 'Fees, online payment and receipts', 'Parent and teacher app'];

/** The frame shared by sign-in and school registration: one card, product on the left, form on the right. */
export function AuthLayout({ headline, children, wide }: { headline: string; children: ReactNode; wide?: boolean }) {
  const theme = useTheme();
  const ThemeIcon = theme.theme === 'dark' ? Moon : theme.theme === 'light' ? Sun : Monitor;
  // On a school's own address the sign-in page carries the school's name, logo and colour.
  const school = useApi<{ school: { name: string; logo: string | null; color: string | null } | null }>(['school-brand', window.location.hostname], '/public/school-brand', undefined, { staleTime: 60_000 }).data?.school;
  useEffect(() => {
    if (school?.color) document.documentElement.style.setProperty('--brand', school.color);
  }, [school?.color]);
  return (
    <div className={`auth ${wide ? 'auth-wide' : ''}`}>
      <button type="button" className="btn btn-ghost btn-icon auth-theme" onClick={theme.cycle} aria-label={`${theme.label}. Change theme`} title={theme.label}><ThemeIcon /></button>
      <div className="auth-shell">
        <aside className="auth-art">
          <div className="auth-brand">
            <img src="/icons/logo-mark.png" alt="" className="auth-mark" />
            <div className="auth-name">Vidya<span>OS</span></div>
          </div>
          <h2>{headline}</h2>
          <ul className="auth-points">
            {POINTS.map((p) => <li key={p}><span><Check /></span>{p}</li>)}
          </ul>
          <div className="auth-preview" aria-hidden="true">
            <img className="desk" src="/screenshots/desktop-dashboard.png" alt="" loading="lazy" />
            <img className="phone" src="/screenshots/mobile-parent-home.png" alt="" loading="lazy" />
          </div>
        </aside>

        <main className="auth-form">
          <div className="auth-card">
            {school ? (
              <div className="auth-school">
                {school.logo && <img src={school.logo} alt="" />}
                <div className="n">{school.name}</div>
                <div className="tiny muted">Powered by VidyaOS</div>
              </div>
            ) : <img className="logo" src="/icons/logo-full.png" alt="VidyaOS — Smart School Management System" />}
            {children}
          </div>
        </main>
      </div>
      <p className="auth-foot">© {new Date().getFullYear()} Ethersoftex Pvt Ltd · Varanasi · Lucknow · +91 91707 04141</p>
    </div>
  );
}
