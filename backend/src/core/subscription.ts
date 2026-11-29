/**
 * Where a school stands with its plan. A school without a paid-until date does not
 * expire (schools set up by hand). After the date there are some days of grace;
 * then the school can still read and export everything, but not change it.
 */
export type SubscriptionState = 'active' | 'expiring' | 'past_due' | 'read_only';

const DAY = 86_400_000;
const WARN_DAYS = 14;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function addDaysTo(date: string, days: number) {
  return new Date(at(date) + days * DAY).toISOString().slice(0, 10);
}

export function subscriptionState(paidUntil: string | null, today: string, graceDays: number): { state: SubscriptionState; paidUntil: string | null; readOnlyFrom: string | null } {
  if (!paidUntil) return { state: 'active', paidUntil: null, readOnlyFrom: null };
  const readOnlyFrom = addDaysTo(paidUntil, graceDays + 1);
  const state = today >= readOnlyFrom ? 'read_only' : today > paidUntil ? 'past_due' : at(paidUntil) - at(today) <= WARN_DAYS * DAY ? 'expiring' : 'active';
  return { state, paidUntil, readOnlyFrom };
}

/**
 * Changes still allowed when a school is read-only: signing in, renewing, parents
 * paying the school's fees, a person's own notifications, and the things that keep
 * children safe (pickup checks and bus trips).
 */
const ALWAYS = [/^\/api\/(auth|payments|subscription|notifications|push)(\/|$|\?)/, /^\/api\/(pickup|driver)\//, /^\/api\/parent\/(children\/[^/]+\/pickup-passes|pickup-passes\/)/];

export const allowedWhenReadOnly = (method: string, url: string) => method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || ALWAYS.some((re) => re.test(url));
