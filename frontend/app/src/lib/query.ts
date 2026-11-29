import { keepPreviousData, QueryClient, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { persistQueryClientSave } from '@tanstack/react-query-persist-client';
import { createStore, del, get, set } from 'idb-keyval';
import { api, ApiError, OfflineError } from './api';

/**
 * React Query with an IndexedDB-persisted cache: every screen the user has opened
 * renders instantly on the next launch and keeps working offline with the last data.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 7 * 24 * 3600_000,
      networkMode: 'offlineFirst',
      refetchOnWindowFocus: true,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && !(err instanceof OfflineError) && count < 2,
    },
    mutations: { networkMode: 'always' },
  },
});

const idb = createStore('vidyaos-cache', 'kv');
const CACHE_KEY = 'react-query';
export const CACHE_BUSTER = 'v1';

export const persister = createAsyncStoragePersister({
  storage: { getItem: (k) => get(k, idb), setItem: (k, v) => set(k, v, idb), removeItem: (k) => del(k, idb) },
  key: CACHE_KEY,
  throttleTime: 500,
});

// Save the cache right away when the app is hidden or closed, so data seen just before
// closing is available offline next time (the throttled save might not have run yet).
if (typeof window !== 'undefined') {
  const flush = () => { void persistQueryClientSave({ queryClient, persister, buster: CACHE_BUSTER }); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}

export const clearPersistedCache = () => del(CACHE_KEY, idb);

/** GET helper: useApi(['students', filters], '/students', filters). `keep` shows the previous page while the next loads. */
export function useApi<T = any>(
  key: unknown[],
  path: string | null,
  query?: Record<string, any>,
  { keep, ...opts }: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> & { keep?: boolean } = {},
) {
  return useQuery<T>({
    queryKey: key,
    queryFn: () => api<T>(path!, { query }),
    ...(keep ? { placeholderData: keepPreviousData as any } : {}),
    ...opts,
    enabled: path !== null && (opts.enabled ?? true),
  });
}
