// Saves what a local demo server answers to the parent app, for the screen tests.
// Usage: node tool/capture_fixtures.mjs [http://127.0.0.1:4000]
// Only run it against demo data: the answers are written into test/fixtures/api.json.
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.argv[2] ?? 'http://127.0.0.1:4000';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) throw new Error('Only a server on this computer.');

const call = async (path, options = {}) => {
  const res = await fetch(`${base}/api${path}`, options);
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${path}: ${JSON.stringify(body)}`);
  return body;
};

const { accessToken } = await call('/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ identifier: 'parent@kvp.school', password: 'Demo@123' }),
});
const headers = { authorization: `Bearer ${accessToken}` };

const answers = {};
const save = async (path) => (answers[path] = await call(path, { headers }));

const me = await save('/auth/me');
await save('/parent/home');
await save('/parent/payments');
await save('/parent/surveys');
await save('/parent/store');
const circulars = await save('/circulars?pageSize=50');
await save('/notifications?pageSize=50');
if (circulars.items[0]) await save(`/circulars/${circulars.items[0].id}`);

const month = new Date().toISOString().slice(0, 7);
for (const child of me.children) {
  const c = `/parent/children/${child.id}`;
  await save(`${c}/attendance?month=${month}`);
  for (const part of ['invoices', 'homework', 'timetable', 'leaves', 'results', 'messages', 'pickup-passes', 'bus',
    'library', 'doubts', 'counsellor', 'ebooks', 'activities', 'career', 'scholarship', 'store-orders']) {
    await save(`${c}/${part}`);
  }
  const subjects = await save(`${c}/flashcards`);
  if (subjects[0]) await save(`${c}/flashcards/today?subject=${encodeURIComponent(subjects[0].subject)}`);
}

await mkdir(new URL('../test/fixtures/', import.meta.url), { recursive: true });
await writeFile(new URL('../test/fixtures/api.json', import.meta.url), `${JSON.stringify({ month, answers }, null, 1)}\n`);
console.log(`Saved ${Object.keys(answers).length} answers for ${me.children.length} children.`);
for (const [path, body] of Object.entries(answers)) {
  const sample = Array.isArray(body) ? `${body.length} rows ${JSON.stringify(body[0] ?? null)}` : JSON.stringify(body);
  console.log(path.replace(/[0-9a-f-]{36}/g, ':id'), sample.slice(0, 260));
}
