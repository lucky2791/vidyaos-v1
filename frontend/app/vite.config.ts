import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WEBSITE_PATHS } from './src/website-paths';
import { cspHeader } from './csp';

// start-local.ps1 -Lan serves the preview over HTTPS with a certificate made for this computer.
const { LAN_TLS_KEY: key, LAN_TLS_CERT: cert } = process.env;
// When SITE_PROXY is set, the public website is served on this same address.
const site = process.env.SITE_PROXY;
const api = process.env.VITE_API_PROXY ?? 'http://localhost:4000';
// A school's own address (<name>.BASE_DOMAIN) opens the app, never the public website.
const base = process.env.BASE_DOMAIN?.toLowerCase();
const isSchoolHost = (host = '') => {
  const name = host.toLowerCase().replace(/:\d+$/, '');
  return !!base && name.endsWith(`.${base}`) && name !== `www.${base}`;
};
const https = key && cert ? { key: readFileSync(key), cert: readFileSync(cert) } : undefined;

/**
 * PWA: custom service worker (src/sw.ts, injectManifest) so we control caching,
 * offline sync and push. The manifest below makes the app installable on Android,
 * iOS (Add to Home Screen) and desktop Chrome/Edge.
 */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // xfwd adds the real caller's address, which the API uses for its sign-in limits.
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:4000', changeOrigin: false, xfwd: true } },
  },
  preview: {
    port: 4173,
    https,
    // The website's addresses come first, so its demo form is not taken for the API.
    proxy: { ...(site ? { [WEBSITE_PATHS.source]: { target: site, changeOrigin: false, xfwd: true, bypass: (req: { headers: { host?: string } }) => (isSchoolHost(req.headers.host) ? '/index.html' : undefined) } } : {}), '/api': { target: api, changeOrigin: false, xfwd: true }, '/iclock': { target: api, changeOrigin: false, xfwd: true } },
  },
  // Source maps would publish the original code to anyone.
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    {
      // iPhone offers to install a certificate only when it is served with this type.
      name: 'lan-ca-type',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url !== '/vidyaos-ca.crt' || !key) return next();
          res.setHeader('Content-Type', 'application/x-x509-ca-cert');
          res.end(readFileSync(new URL('./dist/vidyaos-ca.crt', import.meta.url)));
        });
      },
    },
    {
      // The same security policy a production server sends, so a screen that breaks it is noticed here.
      name: 'app-csp',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          // Website pages are passed on to the website, which has its own headers.
          if (!site || isSchoolHost(req.headers.host) || !WEBSITE_PATHS.test(req.url ?? '')) res.setHeader('Content-Security-Policy', cspHeader);
          next();
        });
      },
    },
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      devOptions: { enabled: false, type: 'module' },
      injectManifest: { globPatterns: ['**/*.{js,css,html,woff2,png,svg,ico}'], globIgnores: ['splash/**', 'screenshots/**'], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024 },
      includeAssets: ['favicon.ico', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'VidyaOS — Smart School',
        short_name: 'VidyaOS',
        description: 'Attendance, fees, circulars and dashboards for schools, teachers and parents.',
        lang: 'en-IN',
        start_url: '/home?source=pwa',
        scope: '/',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        orientation: 'any',
        background_color: '#FFFFFF',
        theme_color: '#1E3FAE',
        categories: ['education', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        screenshots: [
          { src: '/screenshots/desktop-dashboard.png', sizes: '1440x900', type: 'image/png', form_factor: 'wide', label: 'School dashboard' },
          { src: '/screenshots/mobile-parent-home.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'Parent home' },
        ],
        shortcuts: [
          { name: 'Mark attendance', url: '/attendance', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Fees', url: '/fees', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Circulars', url: '/circulars', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
    }),
  ],
});
