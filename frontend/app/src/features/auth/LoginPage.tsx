import { useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, Phone, ShieldCheck, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { PasswordInput } from './PasswordInput';
import { useAuth, type Profile } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { Alert, Button, Field, Input, Segmented, errorMessage } from '@/ui';

// Demo accounts appear only when a build asks for them.
const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
const DEMO_ACCOUNTS = [
  { label: 'School admin', id: 'admin@kvp.school' },
  { label: 'Principal', id: 'principal@kvp.school' },
  { label: 'Accountant', id: 'accounts@kvp.school' },
  { label: 'Class teacher', id: 'teacher@kvp.school' },
  { label: 'Bus driver', id: 'driver@kvp.school' },
  { label: 'Parent (2 schools)', id: '9876500001' },
  { label: 'Platform admin', id: 'admin@ethersoftex.org' },
];

function ProfilePicker({ profiles, onPick, busy }: { profiles: Profile[]; onPick: (p: Profile) => void; busy: boolean }) {
  return (
    <div className="col gap-12">
      <div>
        <h2>Choose a school</h2>
        <p className="muted small mt-4">Your number is linked to more than one school.</p>
      </div>
      <div className="m-list">
        {profiles.map((p) => (
          <button key={p.userId} className="m-item" disabled={busy} onClick={() => onPick(p)}>
            <span className="m-icon"><ShieldCheck /></span>
            <span className="grow"><span className="t" style={{ display: 'block' }}>{p.schoolName ?? 'Ethersoftex platform'}</span><span className="s">{p.role} · {p.name}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}

function OtpBoxes({ length, value, onChange }: { length: number; value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => { refs.current[0]?.focus(); }, []);
  return (
    <div className="otp-inputs" onPaste={(e) => { const d = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length); if (d) { onChange(d); e.preventDefault(); } }}>
      {Array.from({ length }, (_, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={1}
          aria-label={`OTP digit ${i + 1}`} value={value[i] ?? ''}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, '').slice(-1);
            const next = (value.slice(0, i) + d + value.slice(i + 1)).slice(0, length);
            onChange(next);
            if (d && i < length - 1) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => { if (e.key === 'Backspace' && !value[i] && i > 0) refs.current[i - 1]?.focus(); }} />
      ))}
    </div>
  );
}

export function LoginPage() {
  const auth = useAuth();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState<{ devCode?: string; length: number } | null>(null);
  const [code, setCode] = useState('');
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  const submitPassword = (e?: FormEvent, schoolId?: string) => {
    e?.preventDefault();
    return run(async () => { const p = await auth.login(identifier, password, schoolId); if (p) setProfiles(p); });
  };
  const sendOtp = (e?: FormEvent) => {
    e?.preventDefault();
    return run(async () => {
      const r = await auth.requestOtp(phone);
      setOtpSent({ devCode: r.devCode, length: r.devCode?.length ?? 6 });
      setCode(''); setCooldown(30);
    });
  };
  const verify = (e?: FormEvent, schoolId?: string) => {
    e?.preventDefault();
    return run(async () => { const p = await auth.verifyOtp(phone, code, schoolId); if (p) setProfiles(p); });
  };
  useEffect(() => { if (otpSent && code.length === otpSent.length && !busy && !profiles) void verify(); /* auto-submit */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const pickDemo = (id: string) => {
    setProfiles(null); setError(null);
    if (/^\d+$/.test(id)) { setMode('otp'); setPhone(id); setOtpSent(null); }
    else { setMode('password'); setIdentifier(id); setPassword('Demo@123'); }
  };

  return (
    <AuthLayout headline="Run your whole school from one app — on the laptop and on every phone.">
          {profiles ? (
            <ProfilePicker profiles={profiles} busy={busy} onPick={(p) => (mode === 'otp' ? verify(undefined, p.schoolId ?? undefined) : submitPassword(undefined, p.schoolId ?? undefined))} />
          ) : (
            <>
              <h1>Welcome back</h1>
              <p className="muted mt-4">Staff use email and password. Parents can sign in with an OTP on their mobile.</p>
              <div className="mt-16"><Segmented ariaLabel="Sign-in method" value={mode} onChange={(m) => { setMode(m); setError(null); }}
                items={[{ value: 'password', label: <span className="row gap-4"><KeyRound size={14} />Password</span> }, { value: 'otp', label: <span className="row gap-4"><Smartphone size={14} />Mobile OTP</span> }]} /></div>
              {error && <div className="mt-16"><Alert tone="bad">{error}</Alert></div>}

              {mode === 'password' ? (
                <form className="col gap-12 mt-16" onSubmit={submitPassword}>
                  <Field label="Email or mobile number" htmlFor="identifier">
                    <Input id="identifier" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required placeholder="you@school.edu.in" />
                  </Field>
                  <Field label="Password" htmlFor="password">
                    <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                  </Field>
                  <Button type="submit" variant="primary" size="lg" block loading={busy}>Sign in</Button>
                  <div className="tiny muted center">Forgot it? Sign in with a mobile OTP, or ask your school office to reset it.</div>
                </form>
              ) : !otpSent ? (
                <form className="col gap-12 mt-16" onSubmit={sendOtp}>
                  <Field label="Mobile number" htmlFor="phone" hint="We will send a one-time code by SMS.">
                    <div className="input-icon"><Phone /><Input id="phone" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="98765 43210" /></div>
                  </Field>
                  <Button type="submit" variant="primary" size="lg" block loading={busy}>Send OTP</Button>
                </form>
              ) : (
                <form className="col gap-12 mt-16" onSubmit={verify}>
                  <div className="small muted">Enter the code sent to <b>{phone}</b>. <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOtpSent(null)}>Change</button></div>
                  {otpSent.devCode && <Alert tone="info" title="Demo mode">SMS is not connected on this server. Your code is <b className="mono">{otpSent.devCode}</b>.</Alert>}
                  <OtpBoxes length={otpSent.length} value={code} onChange={setCode} />
                  <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={code.length < otpSent.length}>Verify & sign in</Button>
                  <Button variant="ghost" size="sm" disabled={cooldown > 0 || busy} onClick={() => sendOtp()}>{cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}</Button>
                </form>
              )}

              <div className="auth-register">
                <span>New school?</span>
                <Link to="/register" className="btn btn-block">Create your school account</Link>
              </div>

              {DEMO && (
                <div className="demo-accounts">
                  <div className="tiny subtle">Try a demo account (password <b className="mono">Demo@123</b>)</div>
                  <div className="demo-chips">
                    {DEMO_ACCOUNTS.map((a) => (
                      <button key={a.id} type="button" title={a.id} onClick={() => pickDemo(a.id)}>{a.label}</button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
    </AuthLayout>
  );
}

export function isAuthError(e: unknown) {
  return e instanceof ApiError && e.status === 401;
}
