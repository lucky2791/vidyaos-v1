/**
 * Commands that wipe or overwrite data run only against a database on this computer.
 * A server that really means it (a demo or test server) sets ALLOW_REMOTE_DATA_LOSS=yes.
 */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function assertSafeToErase(databaseUrl: string, action: string, env: NodeJS.ProcessEnv = process.env) {
  let host = '';
  try { host = new URL(databaseUrl).hostname; } catch { /* unreadable: treated as remote */ }
  if (LOCAL.has(host) || env.ALLOW_REMOTE_DATA_LOSS === 'yes') return;
  throw new Error(`Refusing to ${action}: the database is on "${host || 'an unknown host'}", not on this computer. ` +
    'This would destroy data. If that is really what you want, set ALLOW_REMOTE_DATA_LOSS=yes.');
}
