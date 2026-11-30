/**
 * What the app's pages may load. Own files only, plus the Razorpay and Cashfree payment windows
 * and pictures over https (map tiles). The preview server in frontend/app sends
 * the same policy (a test keeps the two equal).
 */
export const APP_CSP: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': ["'self'", 'https://checkout.razorpay.com', 'https://sdk.cashfree.com'],
  // The screens set sizes and colours with style attributes.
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
