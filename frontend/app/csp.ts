// Same policy as backend/src/core/csp.ts, for the preview server. Change both together.
export const APP_CSP: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': ["'self'", 'https://checkout.razorpay.com', 'https://sdk.cashfree.com'],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  'font-src': ["'self'", 'data:'],
  'connect-src': ["'self'", 'https://*.razorpay.com', 'https://*.cashfree.com'],
  'frame-src': ['https://*.razorpay.com', 'https://*.cashfree.com'],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'", 'https://*.cashfree.com'],
  'frame-ancestors': ["'none'"],
};

export const cspHeader = Object.entries(APP_CSP).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
