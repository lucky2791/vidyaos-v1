import type { Config } from '../config.js';
import type { Db, Tx } from '../core/db.js';
import { addDays, formatINR, todayIn } from '../core/util.js';
import { applyOverdue } from '../modules/fees/fees.service.js';
import { autoBill } from '../modules/fees/autobill.js';
import { dailySummary } from '../modules/accounts/controls.js';
import { getSettings } from '../modules/settings/settings.service.js';
import { audienceUserIds } from '../modules/comms/audience.js';
import { guardiansOf, notifyUsers } from './notify.js';
import { sendSms } from './sms.js';
import { queueParentSms, rupees, sendParentSms } from './parentsms.js';
import { sendMail } from './mail.js';
import { cleanUp, planReminder } from './housekeeping.js';
import { runtimeConfig, type Runtime } from '../modules/integrations/integrations.service.js';
import { and, eq, inArray, lte, ne, notExists, sql } from 'drizzle-orm';
import { orm, report } from '../core/orm.js';
import { circulars, homework, invoices, notifications, outbox, payments, roles, schools, students, users } from '../db/schema.js';

type Logger = { info: (o: any, m?: string) => void; error: (o: any, m?: string) => void };
type Job = { id: number; schoolId: string | null; kind: string; payload: any; attempts: number };
type Handler = (tx: Tx, job: Job, config: Runtime) => Promise<void>;

const MAX_ATTEMPTS = 5;

/**
 * Background worker over the `outbox` table (Postgres as the queue — no extra infra).
 * Jobs are claimed with FOR UPDATE SKIP LOCKED, so several workers can run safely.
 * Failed jobs retry with exponential backoff, then stop at MAX_ATTEMPTS.
 */
export function createWorker(db: Db, base: Config, log: Logger) {
  const handlers: Record<string, Handler> = {
    // Email by the chosen provider; 'mail.otp' carries a login code and is never retried by hand.
    mail: async (_tx, job, config) => sendMail(config, (m) => log.info({ job: job.id }, m), job.payload),
    'mail.otp': async (_tx, job, config) => sendMail(config, (m) => log.info({ job: job.id }, m), job.payload),

    'sms.otp': async (_tx, job, config) => {
      const { phone, code } = job.payload;
      await sendSms(config, (m) => log.info({ job: job.id }, m), phone, `${code} is your VidyaOS login OTP. It is valid for 5 minutes. Do not share it.`, 'otp', { code });
    },

    'sms.parent': async (tx, job, config) => sendParentSms(tx, config, (m) => log.info({ job: job.id }, m), job.schoolId!, job.payload),

    'attendance.absent': async (tx, job, config) => {
      const { date, studentIds } = job.payload as { date: string; studentIds: string[] };
      const rows = await guardiansOf(tx, studentIds);
      for (const studentId of studentIds) {
        const g = rows.filter((r) => r.studentId === studentId);
        if (!g.length) continue;
        await notifyUsers(tx, config, job.schoolId!, {
          userIds: g.map((r) => r.userId), kind: 'attendance.absent',
          title: `${g[0].firstName} is marked absent`,
          body: `${g[0].firstName} was marked absent on ${date}. If this is wrong, please contact the class teacher.`,
          link: `/attendance?child=${studentId}`,
        });
        await queueParentSms(tx, job.schoolId!, 'absent', g.map((r) => r.userId), { student: g[0].firstName, date });
      }
    },

    'attendance.arrived': async (tx, job, config) => {
      const { studentId, time } = job.payload as { studentId: string; time: string };
      const g = await guardiansOf(tx, [studentId]);
      if (!g.length) return;
      await notifyUsers(tx, config, job.schoolId!, {
        userIds: g.map((r) => r.userId), kind: 'attendance.arrived',
        title: `${g[0].firstName} reached school`, body: `${g[0].firstName} punched in at ${time}.`, link: `/attendance?child=${studentId}`,
      });
    },

    'circular.published': async (tx, job, config) => {
      const [c] = await orm(tx).select({
        id: circulars.id, title: circulars.title, body: circulars.body, audience: circulars.audience, classIds: circulars.classIds,
        sectionIds: circulars.sectionIds, createdBy: circulars.createdBy, priority: circulars.priority,
      }).from(circulars).where(eq(circulars.id, job.payload.circularId as string));
      if (!c) return; // withdrawn before delivery
      const recipients = (await audienceUserIds(tx, c)).filter((u) => u !== c.createdBy);
      await notifyUsers(tx, config, job.schoolId!, {
        userIds: recipients, kind: 'circular',
        title: (c.priority === 'urgent' ? '🔴 ' : c.priority === 'important' ? '📌 ' : '') + c.title,
        body: c.body.slice(0, 140), link: `/circulars/${c.id}`,
      });
      if (c.priority === 'urgent') {
        const parents = await orm(tx).select({ id: users.id }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
          .where(and(eq(roles.key, 'parent'), inArray(users.id, recipients.length ? recipients : [c.createdBy!])));
        await queueParentSms(tx, job.schoolId!, 'notice', parents.map((p) => p.id), { title: c.title });
      }
    },

    'payment.received': async (tx, job, config) => {
      const [p] = await orm(tx).select({
        id: payments.id, amountPaise: payments.amountPaise, receiptNo: payments.receiptNo, studentId: payments.studentId, firstName: students.firstName,
      }).from(payments).innerJoin(students, eq(students.id, payments.studentId)).where(eq(payments.id, job.payload.paymentId as string));
      if (!p) return;
      const g = await guardiansOf(tx, [p.studentId]);
      await notifyUsers(tx, config, job.schoolId!, {
        userIds: g.map((r) => r.userId), kind: 'payment',
        title: `Payment received · ${formatINR(p.amountPaise)}`,
        body: `Fee payment for ${p.firstName} received. Receipt ${p.receiptNo}.`, link: `/fees?receipt=${p.id}`,
      });
      await queueParentSms(tx, job.schoolId!, 'fee_received', g.map((r) => r.userId), { amount: rupees(p.amountPaise), student: p.firstName, receipt: p.receiptNo });
    },

    'homework.published': async (tx, job, config) => {
      const q = orm(tx);
      const [h] = await q.select({ sectionId: homework.sectionId, subject: homework.subject, title: homework.title, dueDate: homework.dueDate })
        .from(homework).where(eq(homework.id, job.payload.homeworkId as string));
      if (!h) return; // removed before delivery
      const pupils = await q.select({ id: students.id }).from(students).where(and(eq(students.sectionId, h.sectionId), eq(students.status, 'active')));
      const rows = await guardiansOf(tx, pupils.map((s) => s.id));
      for (const { id } of pupils) {
        const g = rows.filter((r) => r.studentId === id);
        if (!g.length) continue;
        await notifyUsers(tx, config, job.schoolId!, {
          userIds: g.map((r) => r.userId), kind: 'homework',
          title: `${h.subject} homework for ${g[0].firstName}`,
          body: `${h.title} · due ${h.dueDate}`,
          link: `/homework?child=${id}`,
        });
      }
    },

    'homework.updated': async (tx, job, config) => {
      const q = orm(tx);
      const [h] = await q.select({ sectionId: homework.sectionId, subject: homework.subject, title: homework.title, dueDate: homework.dueDate })
        .from(homework).where(eq(homework.id, job.payload.homeworkId as string));
      if (!h) return; // removed before delivery
      const pupils = await q.select({ id: students.id }).from(students).where(and(eq(students.sectionId, h.sectionId), eq(students.status, 'active')));
      const rows = await guardiansOf(tx, pupils.map((s) => s.id));
      for (const { id } of pupils) {
        const g = rows.filter((r) => r.studentId === id);
        if (!g.length) continue;
        await notifyUsers(tx, config, job.schoolId!, {
          userIds: g.map((r) => r.userId), kind: 'homework',
          title: `${h.subject} homework changed for ${g[0].firstName}`,
          body: `${h.title} · now due ${h.dueDate}`,
          link: `/homework?child=${id}`,
        });
      }
    },

    notify: async (tx, job, config) => {
      await notifyUsers(tx, config, job.schoolId!, job.payload);
    },
  };

  /** Daily fee job per school: overdue + late fee, then due-soon reminders (once per invoice). */
  async function runDailyFees() {
    const active = await db.system((tx) => orm(tx).select({ id: schools.id }).from(schools).where(eq(schools.status, 'active')));
    const config = await runtimeConfig(db, base);
    for (const { id } of active) {
      await db.tenant({ schoolId: id, userId: null }, async (tx) => {
        const s = await getSettings(tx, id, ['school.timezone', 'notifications.fee_reminder_days_before']);
        const today = todayIn(s['school.timezone']);
        // Two workers must not both send today's reminders.
        const [lock] = await report<{ ok: boolean }>(tx, sql`select pg_try_advisory_xact_lock(hashtext('fees.daily'), hashtext(${id})) as ok`);
        if (!lock!.ok) return;
        const [ran] = await orm(tx).select({ id: outbox.id }).from(outbox)
          .where(and(eq(outbox.schoolId, id), eq(outbox.kind, 'fees.daily'), sql`${outbox.payload}->>'date' = ${today}`));
        if (ran) return;
        await autoBill(tx, id, today);
        await dailySummary(tx, id, today);
        const overdue = await applyOverdue(tx, id);
        await planReminder(tx, config, id, today);
        let reminded = 0;
        const days = s['notifications.fee_reminder_days_before'];
        if (days > 0) {
          const q = orm(tx);
          const reminded_ = q.select({ one: sql`1` }).from(notifications)
            .where(and(eq(notifications.kind, 'fee.reminder'), eq(notifications.link, sql`'/fees?invoice=' || ${invoices.id}`)));
          const dueSoon = await q.select({
            id: invoices.id, number: invoices.number, dueDate: invoices.dueDate, studentId: invoices.studentId,
            balance: sql<number>`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise}`,
          }).from(invoices).where(and(inArray(invoices.status, ['due', 'partial']), eq(invoices.dueDate, addDays(today, days)), notExists(reminded_)));
          for (const inv of dueSoon) {
            const g = await guardiansOf(tx, [inv.studentId]);
            await notifyUsers(tx, config, id, {
              userIds: g.map((r) => r.userId), kind: 'fee.reminder',
              title: `Fee due on ${inv.dueDate}`, body: `${formatINR(inv.balance)} is due for ${g[0]?.firstName ?? 'your child'} (${inv.number}).`,
              link: `/fees?invoice=${inv.id}`,
            });
            await queueParentSms(tx, id, 'fee_due', g.map((r) => r.userId), { amount: rupees(inv.balance), student: g[0]?.firstName ?? 'your child', date: inv.dueDate });
            reminded++;
          }
        }
        await orm(tx).insert(outbox).values({ schoolId: id, kind: 'fees.daily', payload: { date: today, ...overdue, reminded }, status: 'done', doneAt: sql`now()` });
        log.info({ schoolId: id, ...overdue, reminded }, 'daily fee job done');
      });
    }
  }

  let cleanedOn = '';
  async function runCleanUp() {
    const day = new Date().toISOString().slice(0, 10);
    if (day === cleanedOn) return;
    const removed = await cleanUp(db);
    cleanedOn = day;
    log.info(removed, 'old data removed');
  }

  async function tick() {
    // Claim a batch, run each job in its own transaction (tenant-scoped when it has a school).
    // Moving run_after hides the job from other workers while this one has it.
    // If this worker dies, the job comes back after the lease.
    const jobs = await db.system((tx) => {
      const q = orm(tx);
      const due = q.select({ id: outbox.id }).from(outbox)
        .where(and(eq(outbox.status, 'pending'), lte(outbox.runAfter, sql`now()`), ne(outbox.kind, 'fees.daily'),
          base.WORKER_ONLY_CODES ? inArray(outbox.kind, ['sms.otp', 'mail.otp']) : undefined))
        .orderBy(outbox.id).limit(20).for('update', { skipLocked: true });
      return q.update(outbox).set({ attempts: sql`${outbox.attempts} + 1`, runAfter: sql`now() + interval '10 minutes'` })
        .where(inArray(outbox.id, due))
        .returning({ id: outbox.id, schoolId: outbox.schoolId, kind: outbox.kind, payload: outbox.payload, attempts: outbox.attempts });
    }) as Job[];
    for (const job of jobs) {
      const handler = handlers[job.kind];
      try {
        if (!handler) throw new Error(`No handler for job kind "${job.kind}"`);
        const config = await runtimeConfig(db, base);
        const run = (tx: Tx) => handler(tx, job, config);
        await (job.schoolId ? db.tenant({ schoolId: job.schoolId, userId: null }, run) : db.system(run));
        await db.system((tx) => orm(tx).update(outbox).set({ status: 'done', doneAt: sql`now()`, lastError: null }).where(eq(outbox.id, job.id)));
      } catch (err: any) {
        const failed = job.attempts >= MAX_ATTEMPTS;
        const backoffSec = Math.min(3600, 2 ** job.attempts * 15);
        await db.system((tx) => orm(tx).update(outbox).set({
          status: failed ? 'failed' : 'pending', lastError: String(err?.message ?? err).slice(0, 500), runAfter: sql`now() + make_interval(secs => ${backoffSec})`,
        }).where(eq(outbox.id, job.id)));
        log.error({ job: job.id, kind: job.kind, err: err?.message }, failed ? 'job failed permanently' : 'job failed, will retry');
      }
    }
    return jobs.length;
  }

  let stopped = false;
  let lastDaily = 0;
  let done: Promise<void> = Promise.resolve();
  const loop = async () => {
    while (!stopped) {
      try {
        if (!base.WORKER_ONLY_CODES && Date.now() - lastDaily > 10 * 60_000) { lastDaily = Date.now(); await runDailyFees(); await runCleanUp(); }
        const n = await tick();
        if (n > 0) continue; // drain quickly while there is work
      } catch (err: any) {
        log.error({ err: err?.message }, 'worker loop error');
      }
      await new Promise((r) => setTimeout(r, base.WORKER_POLL_MS));
    }
  };
  return {
    /** Runs one batch of pending jobs (tests call this directly). */
    tick,
    runDailyFees,
    start() {
      done = loop();
      log.info({ pollMs: base.WORKER_POLL_MS }, 'worker started');
      return this;
    },
    async stop() { stopped = true; await done; },
  };
}

export const startWorker = (db: Db, config: Config, log: Logger) => createWorker(db, config, log).start();
