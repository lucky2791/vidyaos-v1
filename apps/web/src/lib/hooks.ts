import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeOutbox, type OutboxOp } from './outbox';

const MOBILE_QUERY = '(max-width: 768px)';

/** True on phones and small tablets — the app switches to the mobile (app-like) shell. */
export function useIsMobile() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(MOBILE_QUERY); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(MOBILE_QUERY).matches,
  );
}

export function useOnline() {
  return useSyncExternalStore(
    (cb) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; },
    () => navigator.onLine,
  );
}

export function useOutbox() {
  const [ops, setOps] = useState<OutboxOp[]>([]);
  useEffect(() => subscribeOutbox(setOps), []);
  return ops;
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Captures the browser's install prompt (Android / desktop Chrome & Edge). */
let deferredPrompt: any = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; installListeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; installListeners.forEach((f) => f()); });
}
export function useInstallPrompt() {
  const available = useSyncExternalStore(
    (cb) => { installListeners.add(cb); return () => installListeners.delete(cb); },
    () => deferredPrompt !== null,
  );
  return {
    available,
    prompt: async () => {
      if (!deferredPrompt) return false;
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      installListeners.forEach((f) => f());
      return outcome === 'accepted';
    },
  };
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOutside(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onOutside]);
  return ref;
}

/** Keeps list filters in the URL so links and back/forward work. */
export function useSearchState<T extends Record<string, string | undefined>>(defaults: T) {
  const read = () => {
    const p = new URLSearchParams(window.location.search);
    const out = { ...defaults } as T;
    for (const k of Object.keys(defaults)) { const v = p.get(k); if (v !== null) (out as any)[k] = v; }
    return out;
  };
  const [state, setState] = useState<T>(read);
  const update = (patch: Partial<T>) => {
    setState((s) => {
      const next = { ...s, ...patch };
      const p = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(next)) { if (v === undefined || v === '' || v === defaults[k]) p.delete(k); else p.set(k, String(v)); }
      const qs = p.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
      return next;
    });
  };
  return [state, update] as const;
}
