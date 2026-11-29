import { useEffect, useState } from 'react';
import { BellRing, Download, Share, SquarePlus, X } from 'lucide-react';
import { useInstallPrompt } from '@/lib/hooks';
import { currentSubscription, isIOS, isStandalone, pushSupported, subscribePush } from '@/lib/push';
import { Button, useToast } from '@/ui';
import { useAuth } from '@/lib/auth';

const dismissed = (k: string) => localStorage.getItem(`vos.dismiss.${k}`) === '1';
const dismiss = (k: string) => localStorage.setItem(`vos.dismiss.${k}`, '1');

/** "Turn on notifications" card — hidden once enabled, denied, dismissed, or when the school turned push off. */
export function PushCard({ compact }: { compact?: boolean }) {
  const { me } = useAuth();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (dismissed('push') || me?.settings?.['notifications.push_enabled'] === false) return;
    if (!pushSupported()) return; // iOS outside the installed app: the install card explains it
    if (Notification.permission !== 'default') return;
    void currentSubscription().then((s) => setShow(!s));
  }, [me]);
  if (!show) return null;
  const enable = async () => {
    setBusy(true);
    try {
      const r = await subscribePush();
      if (r === 'granted') toast.ok('Notifications are on for this device');
      else if (r === 'denied') toast.info('Notifications are blocked. You can allow them in browser settings.');
      setShow(false);
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ padding: compact ? 12 : 16, display: 'flex', gap: 12, alignItems: 'center', background: 'var(--brand-50)', borderColor: 'transparent' }}>
      <span className="m-icon" style={{ background: 'var(--surface)' }}><BellRing /></span>
      <div className="grow"><div className="bold">Get instant alerts</div><div className="small muted">Absence alerts, fee receipts and circulars on this device.</div></div>
      <Button variant="primary" size="sm" loading={busy} onClick={enable}>Turn on</Button>
      <Button variant="ghost" size="sm" iconOnly aria-label="Dismiss" icon={<X />} onClick={() => { dismiss('push'); setShow(false); }} />
    </div>
  );
}

/** "Install the app" card — native prompt on Android/desktop, instructions on iPhone/iPad. */
export function InstallCard({ compact }: { compact?: boolean }) {
  const install = useInstallPrompt();
  const [hidden, setHidden] = useState(() => dismissed('install') || isStandalone());
  const ios = isIOS();
  if (hidden || (!install.available && !ios)) return null;
  return (
    <div className="card" style={{ padding: compact ? 12 : 16, display: 'flex', gap: 12, alignItems: 'center' }}>
      <img src="/icons/icon-192.png" alt="" width={42} height={42} style={{ borderRadius: 10, flex: 'none' }} />
      <div className="grow">
        <div className="bold">Install VidyaOS</div>
        {ios ? (
          <div className="small muted">Tap <Share size={13} style={{ verticalAlign: -2 }} /> Share, then <SquarePlus size={13} style={{ verticalAlign: -2 }} /> <b>Add to Home Screen</b>.</div>
        ) : <div className="small muted">Open it like an app, works offline.</div>}
      </div>
      {!ios && <Button variant="primary" size="sm" icon={<Download />} onClick={async () => { if (await install.prompt()) setHidden(true); }}>Install</Button>}
      <Button variant="ghost" size="sm" iconOnly aria-label="Dismiss" icon={<X />} onClick={() => { dismiss('install'); setHidden(true); }} />
    </div>
  );
}
