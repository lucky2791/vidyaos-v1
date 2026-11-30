import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const front = path.resolve(here, '../../frontend/app/src/website-paths.ts');
const read = (p: string) => readFileSync(path.resolve(here, p), 'utf8');

describe.skipIf(!existsSync(front))('a deployed server sends the website\'s addresses to the website', () => {
  const addresses = [
    '/', '/features', '/pricing', '/demo', '/privacy', '/terms', '/apps', '/about', '/security', '/resources/anything', '/boards', '/solutions/x', '/school-management-software/lucknow',
    '/_next/static/a.js', '/screens/a.png', '/sitemap.xml', '/sitemaps/pages.xml', '/robots.txt', '/llms.txt', '/og.png', '/api/demo-request',
    '/login', '/register', '/home', '/fees', '/accounts', '/api/health', '/api/auth/login', '/assets/index.js', '/sw.js', '/manifest.webmanifest', '/featuresx', '/demo-x', '/favicon.ico',
  ];
  it.each([['Caddyfile', /@website path_regexp (\S+)/], ['nginx.conf', /location ~ (\S+) \{/]] as const)('%s agrees with the local preview server', async (file, find) => {
    const { WEBSITE_PATHS } = await import(/* @vite-ignore */ front);
    const deployed = new RegExp(find.exec(read(`../deploy/${file}`))![1]!);
    expect(addresses.filter((a) => deployed.test(a))).toEqual(addresses.filter((a) => WEBSITE_PATHS.test(a)));
  });

  it('and the website is part of the stack', () => {
    expect(read('../deploy/docker-compose.yml')).toContain('dockerfile: backend/deploy/website.Dockerfile');
  });
});
