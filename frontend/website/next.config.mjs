// STATIC_EXPORT=1 builds plain files (the form then needs NEXT_PUBLIC_FORM_URL).
const staticExport = process.env.STATIC_EXPORT === '1';

/** @type {import('next').NextConfig} */
export default {
  // route.api.ts files exist only in the server build.
  pageExtensions: staticExport ? ['tsx', 'ts'] : ['tsx', 'ts', 'api.ts'],
  output: staticExport ? 'export' : undefined,
  images: { unoptimized: staticExport, formats: ['image/avif', 'image/webp'] },
  trailingSlash: false,
  poweredByHeader: false,
  // The website needs inline scripts (Next.js and analytics); the rest is closed.
  ...(staticExport ? {} : { headers: async () => [{ source: '/:path*', headers: [
    { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" + (process.env.NEXT_PUBLIC_APP_URL ? ` ${process.env.NEXT_PUBLIC_APP_URL}` : '') },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  ] }] }),
  reactStrictMode: true,
  // When the app shares the website's public address, this port is internal. Opening
  // an app address here goes to the public one (set APP_REDIRECT to that address).
  ...(process.env.APP_REDIRECT && !staticExport
    ? { redirects: async () => ['login', 'register', 'home'].map((p) => ({ source: `/${p}`, destination: `${process.env.APP_REDIRECT.replace(/\/$/, '')}/${p}`, permanent: false })) }
    : {}),
};
