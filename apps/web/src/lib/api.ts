/**
 * API client. The short-lived access token lives only in memory; the refresh token
 * is an httpOnly cookie the browser sends to /api/auth/refresh. On a 401 the client
 * refreshes once (shared between parallel requests) and retries.
 */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: any) {
    super(message);
  }
  get fields(): Record<string, string> {
    return this.details?.fields ?? {};
  }
}

/** Thrown when the network is unreachable (offline, server down). */
export class OfflineError extends Error {
  constructor() {
    super('You are offline. Changes will be saved when the connection is back.');
  }
}

let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
const listeners = new Set<() => void>();

export const tokenStore = {
  get: () => accessToken,
  set: (t: string | null) => { accessToken = t; },
  /** Called when the session cannot be refreshed — the app goes back to login. */
  onExpired: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
};

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
        if (!res.ok) return null;
        const body = await res.json();
        accessToken = body.accessToken;
        return accessToken;
      } catch {
        throw new OfflineError();
      } finally {
        setTimeout(() => { refreshing = null; }, 0);
      }
    })();
  }
  return refreshing;
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query?: Query) {
  if (!query) return path;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${path}${path.includes('?') ? '&' : '?'}${s}` : path;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  raw?: boolean; // return the Response (downloads)
  headers?: Record<string, string>;
}

export async function api<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
  const url = withQuery(`/api${path}`, opts.query);
  const send = async (token: string | null) => {
    try {
      return await fetch(url, {
        method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
        credentials: 'same-origin',
        headers: {
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...opts.headers,
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new OfflineError();
    }
  };

  let res = await send(accessToken);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const fresh = await refreshAccessToken();
    if (!fresh) {
      listeners.forEach((fn) => fn());
      throw new ApiError(401, 'UNAUTHORIZED', 'Your session has ended. Please sign in again.');
    }
    res = await send(fresh);
  }
  if (opts.raw && res.ok) return res as unknown as T;
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    if (res.status === 401 && !path.startsWith('/auth/')) listeners.forEach((fn) => fn());
    throw new ApiError(res.status, e.code ?? 'ERROR', e.message ?? `Request failed (${res.status})`, e.details);
  }
  return data as T;
}

function safeJson(t: string) {
  try { return JSON.parse(t); } catch { return null; }
}

/** Downloads a file from the API (CSV, PDF) with the auth header. */
export async function download(path: string, query?: Query, fallbackName = 'download') {
  const res = await api<Response>(path, { query, raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Opens a PDF (receipt) in a new tab — works in installed PWAs too. */
export async function openPdf(path: string) {
  const win = window.open('', '_blank');
  const res = await api<Response>(path, { raw: true });
  const url = URL.createObjectURL(await res.blob());
  if (win) win.location.href = url;
  else window.location.href = url;
}
