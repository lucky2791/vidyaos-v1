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
  reactStrictMode: true,
};
