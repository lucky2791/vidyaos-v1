import { z } from 'zod';

/**
 * Environment configuration. Everything deployment-specific comes from env;
 * everything school-specific comes from the settings registry (modules/settings).
 * Empty values (KEY=) are treated as "not set" so optional keys fall back to defaults.
 */
const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().url(),
  DATABASE_URL_APP: z.string().url(),
  APP_DB_PASSWORD: z.string().min(8).optional(),
  DB_POOL_MAX: z.coerce.number().int().default(10),

  JWT_SECRET: z.string().min(32),
  /** Encrypts keys saved on the Integrations screen. Defaults to JWT_SECRET; changing it means saving the keys again. */
  SECRETS_KEY: z.string().min(32).optional(),
  /** Folder the database backups are written to, shown on the System health screen. */
  BACKUP_DIR: z.string().optional(),
  /** Folder of the website's SEO and speed reports, shown on the platform's Website screen. */
  SEO_REPORT_DIR: z.string().optional(),
  /** Lets the website complete a purchase with the test gateway. Ignored in production. */
  SIGNUP_TEST_PAYMENTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Which proxies may say who the caller is (X-Forwarded-For): "loopback", "uniquelocal",
   * addresses or ranges separated by commas, a number of proxy hops, or "false".
   */
  TRUST_PROXY: z.string().default('loopback'),
  /** Lets parents "pay" with the built-in test gateway. No money moves. Ignored in production. */
  FEE_TEST_PAYMENTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Platform administrators must use two-step sign-in before they can do anything. */
  REQUIRE_PLATFORM_2FA: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Days a school keeps full use after its paid period ends; then it is read-only. */
  SUBSCRIPTION_GRACE_DAYS: z.coerce.number().int().min(0).max(90).default(15),
  /** Show /api/docs on a production server. */
  API_DOCS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Schools' own addresses are <name>.BASE_DOMAIN, e.g. vidyaos.in (or localhost on one computer). */
  BASE_DOMAIN: z.string().regex(/^[a-z0-9.-]+$/i).optional(),
  /** Where pictures go when the platform chooses "folder on this server". */
  STORAGE_DIR: z.string().default('storage'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().int().default(30),

  PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
  // The address typed into attendance machines. Set it when the API has its own domain.
  DEVICE_SERVER_URL: z.string().url().optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  SERVE_WEB_DIST: z.string().optional(),

  OTP_DEV_ECHO: bool.default(false),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:support@ethersoftex.org'),

  MOCK_GATEWAY_SECRET: z.string().min(16).default('mock-gateway-secret-change-me'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  SMS_PROVIDER: z.enum(['log', 'webhook', 'smsfortius', 'fast2sms', 'twilio']).default('log'),
  SMS_WEBHOOK_URL: z.string().url().optional(),
  SMS_WEBHOOK_TOKEN: z.string().optional(),

  /** Sign-in attempts (login, OTP) allowed per IP per minute. */
  AUTH_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  /** All other API requests allowed per IP per minute. */
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).default(600),

  /**
   * For a computer whose database is far away (every question costs a trip of half a second):
   * how long the sign-in check of a person may be reused. 0 = always ask the database.
   * A disabled account or a changed role then takes up to this long to apply, here and nowhere else.
   */
  AUTH_CACHE_SECONDS: z.coerce.number().int().min(0).max(120).default(0),
  /** Connections opened at start (a new one needs several trips), and how long an idle one is kept (0 = for ever). */
  DB_WARM_CONNECTIONS: z.coerce.number().int().min(0).max(10).default(0),
  RUN_WORKER_IN_PROCESS: bool.default(false),
  // For a copy of real data (localhost): the worker sends sign-in and reset codes only,
  // so no parent or staff member gets reminders or alerts from it.
  WORKER_ONLY_CODES: bool.default(false),
  WORKER_POLL_MS: z.coerce.number().int().default(2000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.OTP_DEV_ECHO) {
    throw new Error('Invalid environment configuration:\n  • OTP_DEV_ECHO must not be true in production: it shows login codes to anyone.');
  }
  return parsed.data;
}
