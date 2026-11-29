import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { Alert, Badge, Button, Card, Field, Input, errorMessage, useToast } from '@/ui';

function qrImage(uri: string) {
  const qr = qrcode(0, 'M');
  qr.addData(uri);
  qr.make();
  return qr.createDataURL(4, 8);
}

/** Two-step sign-in with an authenticator app, for staff and platform accounts. */
export function TwoStep() {
  const { me, reload } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!me) return null;
  const on = !!me.user.twoStep;

  const run = async (e: FormEvent, fn: () => Promise<void>) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await fn(); } catch (x) { setErr(errorMessage(x)); } finally { setBusy(false); }
  };
  const done = async (message: string) => {
    setSetup(null); setPassword(''); setCode('');
    await reload();
    toast.ok(message);
  };

  const codeField = (
    <Field label="6-digit code from the app" htmlFor="two-step-code">
      <Input id="two-step-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
    </Field>
  );

  return (
    <Card title="Two-step sign-in" actions={on ? <Badge tone="ok">On</Badge> : <Badge>Off</Badge>}>
      <div className="col gap-12">
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="small muted">After your password, VidyaOS also asks for a code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator and similar).</div>
        {on ? (
          <form className="col gap-12" onSubmit={(e) => run(e, async () => { await api('/auth/two-step/disable', { body: { code } }); await done('Two-step sign-in is off'); })}>
            {codeField}
            <Button type="submit" variant="danger" loading={busy} style={{ alignSelf: 'flex-start' }}>Switch off</Button>
            <div className="tiny muted">Lost the phone? An administrator can reset your password, which also switches this off.</div>
          </form>
        ) : !setup ? (
          <form className="col gap-12" onSubmit={(e) => run(e, async () => setSetup(await api('/auth/two-step/setup', { body: { password } })))}>
            <Field label="Your password" htmlFor="two-step-password"><PasswordInput id="two-step-password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button type="submit" variant="primary" icon={<ShieldCheck />} loading={busy} style={{ alignSelf: 'flex-start' }}>Set up</Button>
          </form>
        ) : (
          <form className="col gap-12" onSubmit={(e) => run(e, async () => { await api('/auth/two-step/enable', { body: { code } }); await done('Two-step sign-in is on'); })}>
            <div className="small">1. In the authenticator app, add an account and scan this code.</div>
            <img src={qrImage(setup.uri)} alt="QR code for the authenticator app" width={180} height={180} style={{ background: '#fff', borderRadius: 12, imageRendering: 'pixelated' }} />
            <div className="tiny muted">Cannot scan? Type this key into the app: <b className="mono" data-testid="two-step-secret" style={{ wordBreak: 'break-all' }}>{setup.secret}</b></div>
            <div className="small">2. Enter the code the app now shows.</div>
            {codeField}
            <Button type="submit" variant="primary" loading={busy} style={{ alignSelf: 'flex-start' }}>Switch on</Button>
          </form>
        )}
      </div>
    </Card>
  );
}
