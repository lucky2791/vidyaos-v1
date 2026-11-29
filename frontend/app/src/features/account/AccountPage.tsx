import { useEffect, useState, type FormEvent } from 'react';
import { BellRing, Download, KeyRound, LogOut, Share, Smartphone, SquarePlus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { useInstallPrompt, useOutbox } from '@/lib/hooks';
import { discardOp } from '@/lib/outbox';
import { currentSubscription, isIOS, isStandalone, pushSupported, subscribePush, unsubscribePush } from '@/lib/push';
import { fmtDateTime } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, Field, Input, Segmented, Switch, errorMessage, useToast } from '@/ui';
import { setTheme, useTheme } from '@/lib/theme';
import { Page } from '@/layout/Shell';
import { TwoStep } from './TwoStep';

export default function AccountPage() {
  const { me, logout } = useAuth();
  const toast = useToast();
  const install = useInstallPrompt();
  const ops = useOutbox();
  const [push, setPush] = useState<boolean | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => { void currentSubscription().then((s) => setPush(!!s && Notification.permission === 'granted')); }, []);
  if (!me) return null;

  const togglePush = async (on: boolean) => {
    setPushBusy(true);
    try {
      if (on) {
        const r = await subscribePush();
        if (r === 'granted') { setPush(true); toast.ok('Notifications on'); }
        else if (r === 'denied') toast.info('Notifications are blocked for this site. Allow them in your browser settings.');
        else if (r === 'needs-install') toast.info('On iPhone, add VidyaOS to the Home Screen first, then turn notifications on.');
        else toast.info('This browser does not support push notifications.');
      } else { await unsubscribePush(); setPush(false); toast.ok('Notifications off for this device'); }
    } catch (e) { toast.error(e); } finally { setPushBusy(false); }
  };

  return (
    <Page title="My account">
      <div className="grid grid-2">
        <Card>
          <div className="row gap-16">
            <Avatar size="lg" name={me.user.name} />
            <div className="grow">
              <h2>{me.user.name}</h2>
              <div className="small muted">{me.role.name}{me.user.designation ? ` · ${me.user.designation}` : ''}</div>
              <div className="small mt-4">{me.user.email}{me.user.email && me.user.phone ? ' · ' : ''}{me.user.phone}</div>
            </div>
          </div>
          {me.school && <div className="mt-16 small"><span className="muted">School:</span> <b>{me.school.name}</b> <Badge>{me.school.code}</Badge></div>}
          {me.children.length > 0 && <div className="mt-8 small"><span className="muted">Children:</span> {me.children.map((c) => `${c.firstName} (${c.className}-${c.sectionName})`).join(', ')}</div>}
          <div className="mt-8 tiny muted">Last sign-in {fmtDateTime(me.user.lastLoginAt)}</div>
          <Button className="mt-16" variant="danger" icon={<LogOut />} onClick={() => logout()}>Sign out</Button>
        </Card>

        <Card title="This device">
          <div className="col gap-16">
            <div className="row gap-12">
              <span className="m-icon"><BellRing /></span>
              <div className="grow"><div className="bold">Push notifications</div><div className="small muted">{pushSupported() ? 'Absence alerts, receipts and circulars.' : isIOS() && !isStandalone() ? 'Add to Home Screen first (iOS 16.4+).' : 'Not supported in this browser.'}</div></div>
              <Switch label="Push notifications" checked={!!push} disabled={pushBusy || push === null || (!pushSupported() && !isIOS())} onChange={togglePush} />
            </div>
            {push && <Button size="sm" onClick={() => api('/push/test', { method: 'POST' }).then(() => toast.ok('Test notification sent'), toast.error)} style={{ alignSelf: 'flex-start' }}>Send test notification</Button>}
            <div className="row gap-12">
              <span className="m-icon"><Smartphone /></span>
              <div className="grow"><div className="bold">App</div><div className="small muted">{isStandalone() ? 'Installed — running as an app.' : 'Install for a full-screen app that works offline.'}</div></div>
              {!isStandalone() && install.available && <Button size="sm" variant="primary" icon={<Download />} onClick={() => install.prompt()}>Install</Button>}
            </div>
            {!isStandalone() && isIOS() && <Alert tone="info">On iPhone/iPad: tap <Share size={13} style={{ verticalAlign: -2 }} /> Share → <SquarePlus size={13} style={{ verticalAlign: -2 }} /> Add to Home Screen.</Alert>}
            {ops.length > 0 && (
              <div>
                <div className="bold small">Waiting to sync ({ops.length})</div>
                {ops.map((o) => (
                  <div key={o.id} className="row small mt-4"><span className="grow">{o.label}{o.lastError ? <span style={{ color: 'var(--bad)' }}> — {o.lastError}</span> : ''}</span><Button size="sm" variant="ghost" iconOnly aria-label="Discard" icon={<Trash2 />} onClick={() => discardOp(o.id)} /></div>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Appearance />
        <ChangePassword />
        {me.role.key !== 'parent' && <TwoStep />}
      </div>
    </Page>
  );
}

function Appearance() {
  const { theme } = useTheme();
  return (
    <Card title="Appearance">
      <div className="col gap-12">
        <Segmented ariaLabel="Theme" value={theme} onChange={setTheme} items={[{ value: 'system', label: 'Same as device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <div className="small muted">Saved on this device only.</div>
      </div>
    </Card>
  );
}

function ChangePassword() {
  const toast = useToast();
  const { logout } = useAuth();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.next !== f.confirm) return setErr('New passwords do not match.');
    setBusy(true); setErr(null);
    try { await api('/auth/password', { body: { current: f.current, next: f.next } }); toast.ok('Password changed. Please sign in again.'); await logout(); }
    catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Card title="Change password">
      <form className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Current password" hint="Leave empty if you only use OTP." htmlFor="pw-cur"><Input id="pw-cur" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="New password" hint="At least 8 characters." htmlFor="pw-new"><Input id="pw-new" type="password" autoComplete="new-password" minLength={8} required value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        <Field label="Confirm new password" htmlFor="pw-conf"><Input id="pw-conf" type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
        <Button type="submit" variant="primary" icon={<KeyRound />} loading={busy} style={{ alignSelf: 'flex-start' }}>Change password</Button>
        <div className="tiny muted">You will be signed out on all devices.</div>
      </form>
    </Card>
  );
}
