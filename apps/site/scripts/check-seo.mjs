// Run after "next build": every prerendered page must have a unique title and
// description, a canonical address and readable JSON-LD.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.join(process.cwd(), '.next', 'server', 'app');
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.html') ? [path.join(dir, e.name)] : []));
const pick = (html, re) => re.exec(html)?.[1];
const problems = [];
const seen = { title: new Map(), description: new Map() };
let count = 0;

for (const file of files(root)) {
  const name = path.relative(root, file).replace(/\\/g, '/');
  if (name.startsWith('_')) continue;
  const html = readFileSync(file, 'utf8');
  count++;
  const found = {
    title: pick(html, /<title>([^<]*)<\/title>/),
    description: pick(html, /<meta name="description" content="([^"]*)"/),
    canonical: pick(html, /<link rel="canonical" href="([^"]*)"/),
  };
  for (const [k, v] of Object.entries(found)) if (!v) problems.push(`${name}: no ${k}`);
  for (const k of ['title', 'description']) {
    const v = found[k];
    if (v && seen[k].has(v)) problems.push(`${name}: same ${k} as ${seen[k].get(v)}`);
    else if (v) seen[k].set(v, name);
  }
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); } catch { problems.push(`${name}: JSON-LD cannot be read`); }
  }
}

if (!count) problems.push('No pages found to check.');
if (problems.length) {
  console.error(`SEO check failed:\n${problems.slice(0, 40).join('\n')}`);
  process.exit(1);
}
console.log(`SEO check passed: ${count} pages.`);
