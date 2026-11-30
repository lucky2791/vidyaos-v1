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

    'circular.published': async (tx, job, config) => {
      const [c] = await tx<any[]>`select id, title, body, audience, class_ids, section_ids, created_by, priority from circulars where id = ${job.payload.circularId}`;
      if (!c) return; // withdrawn before delivery
      const users = (await audienceUserIds(tx, c)).filter((u) => u !== c.createdBy);
      await notifyUsers(tx, config, job.schoolId!, {
        userIds: users, kind: 'circular',
        title: (c.priority === 'urgent' ? '🔴 ' : c.priority === 'important' ? '📌 ' : '') + c.title,
        body: c.body.slice(0, 140), link: `/circulars/${c.id}`,
      });
      if (c.priority === 'urgent') {
        const parents = await tx<{ id: string }[]>`select u.id from users u join roles r on r.id = u.role_id where r.key = 'parent' and u.id in ${tx(users.length ? users : [c.createdBy])}`;
        await queueParentSms(tx, job.schoolId!, 'notice', parents.map((p) => p.id), { title: c.title });
      }
    },

    'payment.received': async (tx, job, config) => {
      const [p] = await tx<any[]>`
        select p.id, p.amount_paise, p.receipt_no, p.student_id, st.first_name from payments p join students st on st.id = p.student_id where p.id = ${job.payload.paymentId}`;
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
      const [h] = await tx<any[]>`select section_id, subject, title, due_date from homework where id = ${job.payload.homeworkId}`;
      if (!h) return; // removed before delivery
      const students = await tx<{ id: string }[]>`select id from students where section_id = ${h.sectionId} and status = 'active'`;
      const rows = await guardiansOf(tx, students.map((s) => s.id));
      for (const { id } of students) {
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

    notify: async (tx, job, config) => {
      await notifyUsers(tx, config, job.schoolId!, job.payload);
    },
  };

  /** Daily fee job per school: overdue + late fee, then due-soon reminders (once per invoice). */
  async function runDailyFees() {
    const schools = await db.system((tx) => tx<{ id: string }[]>`select id from schools where status = 'active'`);
    const config = await runtimeConfig(db, base);
    for (const { id } of schools) {
      await db.tenant({ schoolId: id, userId: null }, async (tx) => {
        const s = await getSettings(tx, id, ['school.timezone', 'notifications.fee_reminder_days_before']);
        const today = todayIn(s['school.timezone']);
        // Two workers must not both send today's reminders.
        const [lock] = await tx<{ ok: boolean }[]>`select pg_try_advisory_xact_lock(hashtext('fees.daily'), hashtext(${id})) as ok`;
        if (!lock!.ok) return;
        const [ran] = await tx`select 1 from outbox where school_id = ${id} and kind = 'fees.daily' and payload->>'date' = ${today}`;
        if (ran) return;
        await autoBill(tx, id, today);
        await dailySummary(tx, id, today);
        const overdue = await applyOverdue(tx, id);
        await planReminder(tx, config, id, today);
        let reminded = 0;
        const days = s['notifications.fee_reminder_days_before'];
        if (days > 0) {
          const dueSoon = await tx<any[]>`
            select i.id, i.number, i.due_date, i.student_id, i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise as balance
            from invoices i where i.status in ('due', 'partial') and i.due_date = ${addDays(today, days)}
              and not exists (select 1 from notifications n where n.kind = 'fee.reminder' and n.link = '/fees?invoice=' || i.id)`;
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
        await tx`insert into outbox (school_id, kind, payload, status, done_at)
                 values (${id}, 'fees.daily', ${tx.json({ date: today, ...overdue, reminded })}, 'done', now())`;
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
    const jobs = await db.system((tx) => tx<Job[]>`
      -- Moving run_after hides the job from other workers while this one has it.
      -- If this worker dies, the job comes back after the lease.
      update outbox set attempts = attempts + 1, run_after = now() + interval '10 minutes' where id in (
        select id from outbox where status = 'pending' and run_after <= now() and kind <> 'fees.daily'
        order by id limit 20 for update skip locked)
      returning id, school_id, kind, payload, attempts`);
    for (const job of jobs) {
      const handler = handlers[job.kind];
      try {
        if (!handler) throw new Error(`No handler for job kind "${job.kind}"`);
        const config = await runtimeConfig(db, base);
        const run = (tx: Tx) => handler(tx, job, config);
        await (job.schoolId ? db.tenant({ schoolId: job.schoolId, userId: null }, run) : db.system(run));
        await db.system((tx) => tx`update outbox set status = 'done', done_at = now(), last_error = null where id = ${job.id}`);
      } catch (err: any) {
        const failed = job.attempts >= MAX_ATTEMPTS;
        const backoffSec = Math.min(3600, 2 ** job.attempts * 15);
        await db.system((tx) => tx`
          update outbox set status = ${failed ? 'failed' : 'pending'}, last_error = ${String(err?.message ?? err).slice(0, 500)},
            run_after = now() + make_interval(secs => ${backoffSec}) where id = ${job.id}`);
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
        if (Date.now() - lastDaily > 10 * 60_000) { lastDaily = Date.now(); await runDailyFees(); await runCleanUp(); }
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
