import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, OfflineError, refreshAccessToken, tokenStore } from './api';
import { clearPersistedCache } from './query';
import { unsubscribePush } from './push';
import { setOutboxOwner } from './outbox';

export interface Me {
  user: { id: string; name: string; email: string | null; phone: string | null; designation: string | null; lastLoginAt: string | null; twoStep?: boolean };
  role: { key: string; name: string };
  permissions: string[];
  school: { id: string; name: string; code: string; city: string | null; board: string; address?: string | null; phone?: string | null; email?: string | null; subdomain?: string | null } | null;
  settings: Record<string, any> | null;
  /** Online fee payment was chosen but the school's Razorpay account is not connected yet. */
  paymentSetupPending?: boolean;
  /** Parts of the product the school's plan does not include. */
  excludedModules?: string[];
  subscription?: { state: 'active' | 'expiring' | 'past_due' | 'read_only'; paidUntil: string | null; readOnlyFrom: string | null } | null;
  children: { id: string; firstName: string; lastName: string; admissionNo: string; gender: string; className: string; sectionName: string; relation: string }[];
  sections: { id: string; name: string; className: string; classId: string }[];
}

export interface Profile { userId: string; schoolId: string | null; schoolName: string | null; role: string | null; name: string }
type LoginResponse = { accessToken: string } | { needsProfile: true; profiles: Profile[] } | { needsCode: true; codeToken: string };

interface AuthState {
  status: 'loading' | 'anon' | 'ready';
  me: Me | null;
  offlineSession: boolean;
  can: (...perms: string[]) => boolean;
  isParent: boolean;
  isPlatform: boolean;
  login: (identifier: string, password: string, schoolId?: string) => Promise<Profile[] | null>;
  requestOtp: (phone: string) => Promise<{ devCode?: string; expiresIn: number }>;
  verifyOtp: (phone: string, code: string, schoolId?: string) => Promise<Profile[] | null>;
  /** Set while the second sign-in step (authenticator code) is waiting. */
  codeToken: string | null;
  enterCode: (code: string) => Promise<void>;
  cancelCode: () => void;
  resetPassword: (phone: string, code: string, next: string, schoolId?: string) => Promise<Profile[] | null>;
  requestEmailCode: (email: string) => Promise<{ devCode?: string; expiresIn: number }>;
  resetPasswordByEmail: (email: string, code: string, next: string, schoolId?: string) => Promise<Profile[] | null>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const ME_KEY = 'vos.me';
// Set when "Sign out" could not reach the server, which still holds the session.
const SIGNOUT_KEY = 'vos.signout';

/** Ends the session on the server; remembered for later when that is not possible now. */
async function endServerSession() {
  try {
    await api('/auth/logout', { method: 'POST' });
    localStorage.removeItem(SIGNOUT_KEY);
  } catch {
    localStorage.setItem(SIGNOUT_KEY, '1');
  }
}

function applyBrand(me: Me | null) {
  const color = me?.settings?.['branding.primary_color'];
  document.documentElement.style.setProperty('--brand', color || '#2D5BFF');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [offlineSession, setOfflineSession] = useState(false);
  const [codeToken, setCodeToken] = useState<string | null>(null);

  const loadMe = useCallback(async () => {
    const data = await api<Me>('/auth/me');
    localStorage.setItem(ME_KEY, JSON.stringify(data));
    setOutboxOwner(data.user.id);
    setMe(data);
    applyBrand(data);
    setOfflineSession(false);
    setStatus('ready');
  }, []);

  const reset = useCallback(async () => {
    tokenStore.set(null);
    localStorage.removeItem(ME_KEY);
    setOutboxOwner(null);
    qc.clear();
    await clearPersistedCache();
    setMe(null);
    applyBrand(null);
    setStatus('anon');
  }, [qc]);

  // Boot: restore the session from the refresh cookie; offline → use the cached profile.
  useEffect(() => {
    (async () => {
      try {
        // A sign-out that is still waiting comes first: never restore that session.
        if (localStorage.getItem(SIGNOUT_KEY)) {
          await endServerSession();
          return reset();
        }
        const token = await refreshAccessToken();
        if (!token) return reset();
        await loadMe();
      } catch (err) {
        const cached = localStorage.getItem(ME_KEY);
        if (err instanceof OfflineError && cached) {
          const data = JSON.parse(cached) as Me;
          setOutboxOwner(data.user.id);
          setMe(data);
          applyBrand(data);
          setOfflineSession(true);
          setStatus('ready');
        } else {
          await reset();
        }
      }
    })();
  }, [loadMe, reset]);

  // When the connection comes back after an offline start, finish signing in.
  useEffect(() => {
    if (!offlineSession) return;
    const retry = () => refreshAccessToken().then((t) => (t ? loadMe() : reset())).catch(() => {});
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [offlineSession, loadMe, reset]);

  useEffect(() => tokenStore.onExpired(() => { void reset(); }), [reset]);

  useEffect(() => {
    const finishSignOut = () => { if (localStorage.getItem(SIGNOUT_KEY)) void endServerSession(); };
    window.addEventListener('online', finishSignOut);
    return () => window.removeEventListener('online', finishSignOut);
  }, []);

  const finish = useCallback(async (res: LoginResponse) => {
    if ('needsProfile' in res) return res.profiles;
    if ('needsCode' in res) { setCodeToken(res.codeToken); return null; }
    setCodeToken(null);
    tokenStore.set(res.accessToken);
    // The new sign-in replaced the old session.
    localStorage.removeItem(SIGNOUT_KEY);
    qc.clear();
    await loadMe();
    return null;
  }, [qc, loadMe]);

  const value = useMemo<AuthState>(() => {
    const perms = new Set(me?.permissions ?? []);
    return {
      status, me, offlineSession,
      can: (...p) => p.some((x) => perms.has(x)),
      isParent: me?.role.key === 'parent',
      isPlatform: me?.role.key === 'platform_admin',
      login: async (identifier, password, schoolId) => finish(await api<LoginResponse>('/auth/login', { body: { identifier, password, schoolId } })),
      requestOtp: (phone) => api('/auth/otp/request', { body: { phone } }),
      verifyOtp: async (phone, code, schoolId) => finish(await api<LoginResponse>('/auth/otp/verify', { body: { phone, code, schoolId } })),
      codeToken,
      cancelCode: () => setCodeToken(null),
      enterCode: async (code) => { await finish(await api<LoginResponse>('/auth/two-step', { body: { codeToken, code } })); },
      requestEmailCode: (email) => api('/auth/password/email-code', { body: { email } }),
      resetPasswordByEmail: async (email, code, next, schoolId) => finish(await api<LoginResponse>('/auth/password/reset-email', { body: { email, code, next, schoolId } })),
      resetPassword: async (phone, code, next, schoolId) => finish(await api<LoginResponse>('/auth/password/reset', { body: { phone, code, next, schoolId } })),
      logout: async () => {
        await unsubscribePush().catch(() => {});
        await endServerSession();
        await reset();
      },
      reload: loadMe,
    };
  }, [status, me, offlineSession, codeToken, finish, reset, loadMe]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

/** Convenience for screens that only render when signed in. */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error('Not signed in');
  return me;
}
