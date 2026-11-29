// Lab measurements of main pages in a phone-sized browser on a slowed connection.
//
//   node scripts/perf-report.mjs [base-url] [--out report-folder]
//
// These are test-bench figures for comparing one build with another. What real
// visitors experience (Core Web Vitals) comes from Search Console once live.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? args.splice(outAt, 2)[1] : 'seo-report';
const BASE = (args[0] || process.env.SEO_AUDIT_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const PAGES = ['/', '/features', '/pricing', '/demo', '/resources', '/school-management-software/lucknow'];
// Playwright is installed with the app's browser tests.
const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium, devices } = createRequire(path.join(here, '../../app/package.json'))('@playwright/test');

const browser = await chromium.launch();
const results = [];
for (const p of PAGES) {
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  // Roughly a mid-range phone on 4G.
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    window.__v = { lcp: 0, cls: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__v.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 90_000 });
  await page.waitForTimeout(1000);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const kb = (list) => Math.round(list.reduce((s, r) => s + r.transferSize, 0) / 1024);
    return {
      ttfbMs: Math.round(nav.responseStart), lcpMs: Math.round(window.__v.lcp), cls: Math.round(window.__v.cls * 1000) / 1000,
      totalKb: kb(res) + Math.round(nav.transferSize / 1024), jsKb: kb(res.filter((r) => r.initiatorType === 'script' || r.name.endsWith('.js'))),
      imageKb: kb(res.filter((r) => r.initiatorType === 'img')), requests: res.length + 1,
    };
  });
  results.push({ page: p, ...m });
  await context.close();
}
await browser.close();

// Google's "good" limits.
const verdict = (r) => (r.lcpMs <= 2500 && r.cls <= 0.1 ? 'good' : r.lcpMs <= 4000 && r.cls <= 0.25 ? 'needs work' : 'poor');
mkdirSync(OUT, { recursive: true });
const summary = { checkedAt: new Date().toISOString(), base: BASE, results: results.map((r) => ({ ...r, verdict: verdict(r) })) };
writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(summary, null, 1));
writeFileSync(path.join(OUT, 'perf.md'), `# Performance (lab)\n\nChecked ${summary.checkedAt.slice(0, 10)}; phone viewport, slowed network and processor.\n\n| Page | LCP ms | CLS | TTFB ms | Total KB | JS KB | Images KB | Verdict |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |\n${summary.results.map((r) => `| ${r.page} | ${r.lcpMs} | ${r.cls} | ${r.ttfbMs} | ${r.totalKb} | ${r.jsKb} | ${r.imageKb} | ${r.verdict} |`).join('\n')}\n`);
console.table(summary.results);
