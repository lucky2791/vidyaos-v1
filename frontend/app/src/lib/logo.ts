import { useAuth } from './auth';
import { useApi } from './query';

/** The signed-in school's logo as a data URL, or null. Kept for offline use with the other screens. */
export function useSchoolLogo(): string | null {
  const { me } = useAuth();
  const q = useApi<{ logo: string | null }>(['school-logo', me?.school?.id ?? ''], '/school/logo', undefined, { enabled: !!me?.school, staleTime: 5 * 60_000 });
  return me?.school ? q.data?.logo ?? null : null;
}
