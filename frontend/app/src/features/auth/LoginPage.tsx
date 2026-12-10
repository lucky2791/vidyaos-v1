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
  // "Forgot password": the OTP then sets a new password instead of only signing in.
  const [forgot, setForgot] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [secondCode, setSecondCode] = useState('');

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
      // With "Forgot password" the code can go to the email on the account instead.
      const r = forgot && phone.includes('@') ? await auth.requestEmailCode(phone) : await auth.requestOtp(phone);
      setOtpSent({ devCode: r.devCode, length: r.devCode?.length ?? 6 });
      setCode(''); setCooldown(30);
    });
  };
  const verify = (e?: FormEvent, schoolId?: string) => {
    e?.preventDefault();
    return run(async () => {
      const p = !forgot ? await auth.verifyOtp(phone, code, schoolId)
        : phone.includes('@') ? await auth.resetPasswordByEmail(phone, code, newPassword, schoolId) : await auth.resetPassword(phone, code, newPassword, schoolId);
      if (p) setProfiles(p);
    });
  };
  const startForgot = () => {
    setForgot(true); setMode('otp'); setError(null); setOtpSent(null); setNewPassword('');
    if (identifier.includes('@') || /^[+\d\s-]{10,}$/.test(identifier)) setPhone(identifier);
  };
  const endForgot = () => { setForgot(false); setMode('password'); setError(null); setOtpSent(null); };
  const submitSecond = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => { await auth.enterCode(secondCode); });
  };
  useEffect(() => { if (otpSent && !forgot && code.length === otpSent.length && !busy && !profiles) void verify(); /* auto-submit */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const pickDemo = (id: string) => {
    setProfiles(null); setError(null); setForgot(false); auth.cancelCode();
    if (/^\d+$/.test(id)) { setMode('otp'); setPhone(id); setOtpSent(null); }
    else { setMode('password'); setIdentifier(id); setPassword('Demo@123'); }
  };

  return (
    <AuthLayout headline="Run your whole school from one app — on the laptop and on every phone.">
          {auth.codeToken ? (
            <form className="col gap-12" onSubmit={submitSecond}>
              <div>
                <h1>Enter your code</h1>
                <p className="muted mt-4">Open your authenticator app and type the 6-digit code for VidyaOS.</p>
              </div>
              {error && <Alert tone="bad">{error}</Alert>}
              <Field label="Authenticator code" htmlFor="second-code">
                <Input id="second-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus required value={secondCode} onChange={(e) => setSecondCode(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={secondCode.length < 6}>Verify</Button>
              <Button variant="ghost" size="sm" onClick={() => { auth.cancelCode(); setSecondCode(''); setProfiles(null); setError(null); }}>Back to sign in</Button>
            </form>
          ) : profiles ? (
            <ProfilePicker profiles={profiles} busy={busy} onPick={(p) => (mode === 'otp' ? verify(undefined, p.schoolId ?? undefined) : submitPassword(undefined, p.schoolId ?? undefined))} />
          ) : (
            <>
              <h1>{forgot ? 'Reset your password' : 'Welcome back'}</h1>
              <p className="muted mt-4">{forgot ? 'We send a code to your email or mobile number, then you choose a new password.' : 'Staff use email and password. Parents can sign in with an OTP on their mobile.'}</p>
              {!forgot && <div className="mt-16"><Segmented ariaLabel="Sign-in method" value={mode} onChange={(m) => { setMode(m); setError(null); }}
                items={[{ value: 'password', label: <span className="row gap-4"><KeyRound size={14} />Password</span> }, { value: 'otp', label: <span className="row gap-4"><Smartphone size={14} />Mobile OTP</span> }]} /></div>}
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
                  <Button variant="ghost" size="sm" onClick={startForgot}>Forgot password?</Button>
                </form>
              ) : !otpSent ? (
                <form className="col gap-12 mt-16" onSubmit={sendOtp}>
                  <Field label={forgot ? 'Email or mobile number' : 'Mobile number'} htmlFor="phone" hint={forgot ? 'Use the one on your account.' : 'We will send a one-time code by SMS.'}>
                    <div className="input-icon"><Phone /><Input id="phone" inputMode={forgot ? 'text' : 'tel'} autoComplete={forgot ? 'username' : 'tel'} value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder={forgot ? 'you@school.edu.in or 98765 43210' : '98765 43210'} /></div>
                  </Field>
                  <Button type="submit" variant="primary" size="lg" block loading={busy}>Send OTP</Button>
                </form>
              ) : (
                <form className="col gap-12 mt-16" onSubmit={verify}>
                  <div className="small muted">Enter the code sent to <b>{phone}</b>. <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOtpSent(null)}>Change</button></div>
                  {otpSent.devCode && <Alert tone="info" title="Test mode">This server shows the code here. Your code is <b className="mono">{otpSent.devCode}</b>.</Alert>}
                  <OtpBoxes length={otpSent.length} value={code} onChange={setCode} />
                  {forgot && (
                    <Field label="New password" hint="At least 8 characters." htmlFor="new-password">
                      <PasswordInput id="new-password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                    </Field>
                  )}
                  <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={code.length < (otpSent.devCode ? otpSent.length : phone.includes('@') ? 6 : 4) || (forgot && newPassword.length < 8)}>{forgot ? 'Set password & sign in' : 'Verify & sign in'}</Button>
                  <Button variant="ghost" size="sm" disabled={cooldown > 0 || busy} onClick={() => sendOtp()}>{cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}</Button>
                </form>
              )}

              {forgot && (
                <div className="col gap-4 mt-12">
                  <div className="tiny muted center">No code arriving? Ask your school office to reset the password.</div>
                  <Button variant="ghost" size="sm" onClick={endForgot}>Back to sign in</Button>
                </div>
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
