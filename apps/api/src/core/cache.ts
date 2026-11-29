/**
 * Short-lived, per-school memory cache for expensive read-only summaries.
 * Any successful write request by someone of the school clears that school's entries;
 * the time limit covers writes from elsewhere (payment webhook, worker, other servers).
 * Callers must check permissions before reading, and put everything that changes the
 * result (scope, date, thresholds) into the key.
 */
export class SchoolCache {
  private schools = new Map<string, Map<string, { until: number; value: Promise<unknown> }>>();

  constructor(private readonly ttlMs = 30_000) {}

  get<T>(schoolId: string, key: string, load: () => Promise<T>): Promise<T> {
    let entries = this.schools.get(schoolId);
    if (!entries) this.schools.set(schoolId, (entries = new Map()));
    const hit = entries.get(key);
    if (hit && hit.until > Date.now()) return hit.value as Promise<T>;
    // The promise is stored at once, so requests arriving together share one computation.
    const value = load();
    entries.set(key, { until: Date.now() + this.ttlMs, value });
    value.catch(() => entries.delete(key));
    return value;
  }

  clear(schoolId: string) {
    this.schools.delete(schoolId);
  }
}
