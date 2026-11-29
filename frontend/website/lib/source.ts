/** Where this visit came from, kept for the visit only (no cookie, nothing about the person). */
export interface Source { utmSource: string; utmMedium: string; utmCampaign: string; landingPage: string; referrer: string }

declare global { interface Window { gtag?: (...args: unknown[]) => void } }

const KEY = 'vos.source';

export function source(): Source {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return JSON.parse(saved) as Source;
  } catch { /* storage switched off */ }
  const q = new URLSearchParams(window.location.search);
  let referrer = '';
  try { const r = new URL(document.referrer); if (r.host !== window.location.host) referrer = r.host; } catch { /* direct visit */ }
  const value = { utmSource: q.get('utm_source') ?? '', utmMedium: q.get('utm_medium') ?? '', utmCampaign: q.get('utm_campaign') ?? '', landingPage: window.location.pathname, referrer };
  try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage switched off */ }
  return value;
}
