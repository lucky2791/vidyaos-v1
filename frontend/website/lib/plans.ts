import { API_URL } from './config';

export interface Plan {
  key: string; name: string; tagline: string; features: string[]; pricePaise: number; minYearlyPaise: number;
  studentLimit: number | null; trialDays: number; selfServe: boolean; popular: boolean;
}
export interface Plans { plans: Plan[]; gstPercent: number; onlinePurchase: boolean }

/** Plans as set by the platform admin, refreshed every minute. Null if the app cannot be reached. */
export async function loadPlans(): Promise<Plans | null> {
  try {
    const res = await fetch(`${API_URL}/api/public/plans`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(4000) });
    return res.ok ? ((await res.json()) as Plans) : null;
  } catch {
    return null;
  }
}
