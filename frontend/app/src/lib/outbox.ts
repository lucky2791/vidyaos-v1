import { createStore, del, entries, set } from 'idb-keyval';
import { api, ApiError, OfflineError } from './api';

/**
 * Offline outbox. Writes that must not be lost (attendance, read receipts) go through
 * `sendOrQueue`. If the network is down they are stored in IndexedDB and replayed:
 *  - by the app when it comes back online / regains focus, and
 *  - by the service worker's Background Sync, even if the app is closed (Chrome/Android).
 * Every op carries an opId so the server can ignore duplicates.
 */
export interface OutboxOp {
  id: string;
  method: 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  label: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
  /** Who saved it: only their own session may send it. */
  owner?: string;
}

let owner: string | null = null;
/** The signed-in person, or null. Their waiting items are shown and sent; others stay for them. */
export function setOutboxOwner(userId: string | null) {
  owner = userId;
  void notify();
}
const mine = (op: OutboxOp) => !op.owner || op.owner === owner;

export const OUTBOX_DB = 'vidyaos-outbox';
const store = createStore(OUTBOX_DB, 'ops');
const subscribers = new Set<(ops: OutboxOp[]) => void>();

export async function listOutbox(): Promise<OutboxOp[]> {
  const all = await entries<string, OutboxOp>(store);
  return all.map(([, v]) => v).filter(mine).sort((a, b) => a.createdAt - b.createdAt);
}

async function notify() {
  const ops = await listOutbox();
  subscribers.forEach((fn) => fn(ops));
}

export function subscribeOutbox(fn: (ops: OutboxOp[]) => void) {
  subscribers.add(fn);
  void listOutbox().then(fn);
  return () => { subscribers.delete(fn); };
}

async function registerBackgroundSync() {
  try {
    // `ready` never settles when no service worker is active; saving must not wait for it.
    const reg = await Promise.race([navigator.serviceWorker?.ready, new Promise<undefined>((r) => setTimeout(r, 1500))]);
    await (reg as any)?.sync?.register('vos-outbox');
  } catch { /* Background Sync not supported (iOS/Firefox): the app flushes on reconnect */ }
}

export type SendResult<T> = { status: 'sent'; data: T } | { status: 'queued'; op: OutboxOp };

export async function sendOrQueue<T = unknown>(op: Omit<OutboxOp, 'createdAt' | 'attempts' | 'owner'>): Promise<SendResult<T>> {
  try {
    const data = await api<T>(op.path, { method: op.method, body: op.body });
    return { status: 'sent', data };
  } catch (err) {
    if (!(err instanceof OfflineError)) throw err;
    const queued: OutboxOp = { ...op, createdAt: Date.now(), attempts: 0, owner: owner ?? undefined };
    await set(op.id, queued, store);
    await registerBackgroundSync();
    await notify();
    return { status: 'queued', op: queued };
  }
}

let flushing: Promise<{ sent: number; failed: number }> | null = null;

/** Replays queued ops in order. Stops at the first network failure; drops ops the server rejects. */
export function flushOutbox(): Promise<{ sent: number; failed: number }> {
  if (flushing) return flushing;
  if (!owner) return Promise.resolve({ sent: 0, failed: 0 });
  flushing = (async () => {
    let sent = 0;
    let failed = 0;
    for (const op of await listOutbox()) {
      try {
        await api(op.path, { method: op.method, body: op.body });
        await del(op.id, store);
        sent++;
      } catch (err) {
        if (err instanceof OfflineError) break;
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 401) {
          // The server will never accept it (e.g. edit window closed) — keep a record but stop retrying.
          await set(op.id, { ...op, attempts: op.attempts + 1, lastError: err.message }, store);
          if (op.attempts + 1 >= 3) await del(op.id, store);
          failed++;
        } else break;
      }
    }
    await notify();
    return { sent, failed };
  })().finally(() => { flushing = null; });
  return flushing;
}

export async function discardOp(id: string) {
  await del(id, store);
  await notify();
}
