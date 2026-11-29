import { Link } from 'react-router-dom';
import { ChevronRight, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Avatar } from '@/ui';
import { Page } from '@/layout/Shell';
import { navFor } from '@/layout/nav';
import { InstallCard } from './Prompts';

/** Mobile "More" tab: every screen the role can open, plus account. */
export default function MorePage() {
  const auth = useAuth();
  const items = navFor(auth).filter((i) => i.to !== '/home');
  return (
    <Page title="More">
      <div className="col gap-12">
        <Link to="/account" className="card card-pad row gap-12" style={{ color: 'var(--text)' }}>
          <Avatar size="lg" name={auth.me!.user.name} />
          <div className="grow"><div className="bold">{auth.me!.user.name}</div><div className="small muted">{auth.me!.role.name}{auth.me!.school ? ` · ${auth.me!.school.name}` : ''}</div></div>
          <ChevronRight className="chev" style={{ color: 'var(--text-3)' }} />
        </Link>
        <InstallCard compact />
        <div className="m-list">
          {items.map((i) => (
            <Link key={i.to} to={i.to} className="m-item"><span className="m-icon"><i.icon /></span><span className="grow t">{i.label}</span><ChevronRight className="chev" /></Link>
          ))}
        </div>
        <div className="m-list">
          <button className="m-item" onClick={() => auth.logout()} style={{ color: 'var(--bad)' }}><span className="m-icon" style={{ background: 'var(--bad-bg)', color: 'var(--bad)' }}><LogOut /></span><span className="grow t">Sign out</span></button>
        </div>
        <div className="center tiny muted">VidyaOS 1.0 · by Ethersoftex</div>
      </div>
    </Page>
  );
}
