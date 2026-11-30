import type { Tx } from '../../core/db.js';
import { AppError, badRequest, notFound } from '../../core/errors.js';
import { PARENT_ROLE } from '../../core/permissions.js';
import { normalizePhone } from '../auth/auth.service.js';
import { queueParentSms } from '../../jobs/parentsms.js';
import { and, asc, between, desc, eq, exists, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { orm, report } from '../../core/orm.js';
import { academicYears, attendance, classes, guardians, invoices, roles, sections, students, users } from '../../db/schema.js';

export interface GuardianInput {
  name: string;
  phone: string;
  email?: string;
  relation: 'Father' | 'Mother' | 'Guardian' | 'Parent';
  isPrimary?: boolean;
}

export interface StudentInput {
  admissionNo: string;
  firstName: string;
  lastName?: string;
  gender: 'M' | 'F' | 'O';
  dob?: string | null;
  sectionId: string;
  rollNo?: number | null;
  bloodGroup?: string | null;
  address?: string | null;
  admittedOn?: string;
  category?: string | null;
  apaarId?: string | null;
  pen?: string | null;
  previousSchool?: string | null;
}

export interface StudentFilters {
  q?: string;
  classId?: string;
  sectionId?: string;
  status?: 'active' | 'inactive' | 'alumni';
  gender?: 'M' | 'F' | 'O';
  hasDues?: boolean;
  /** False: the search text is not matched against parents' phone numbers. */
  phoneSearch?: boolean;
}

export const SORTS = {
  name: [asc(students.firstName), asc(students.lastName)],
  admission: [asc(students.admissionNo)],
  class: [asc(classes.grade), asc(sections.name), asc(students.rollNo)],
  recent: [desc(students.createdAt)],
};

const OPEN = ['due', 'partial', 'overdue'];
const balance = sql`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise} - ${invoices.paidPaise}`;

/** Condition for the list filters, shared by the list endpoint and CSV export. */
export function studentWhere(tx: Tx, f: StudentFilters): SQL | undefined {
  const q = orm(tx);
  const like = f.q ? `%${f.q.trim()}%` : null;
  const guardianMatches = (text: string) => exists(q.select({ one: sql`1` }).from(guardians)
    .innerJoin(users, eq(users.id, guardians.userId))
    .where(and(eq(guardians.studentId, students.id), or(f.phoneSearch === false ? undefined : ilike(users.phone, text), ilike(users.name, text)))));
  return and(
    like ? or(sql`${students.firstName} || ' ' || ${students.lastName} ilike ${like}`, ilike(students.admissionNo, like), guardianMatches(like)) : undefined,
    f.classId ? eq(students.classId, f.classId) : undefined,
    f.sectionId ? eq(students.sectionId, f.sectionId) : undefined,
    f.status ? eq(students.status, f.status) : undefined,
    f.gender ? eq(students.gender, f.gender) : undefined,
    f.hasDues ? exists(q.select({ one: sql`1` }).from(invoices).where(and(eq(invoices.studentId, students.id), inArray(invoices.status, OPEN)))) : undefined,
  );
}

/** Student rows for lists, the profile and exports: add where, order and limit. */
export function studentRows(tx: Tx) {
  const q = orm(tx);
  const first = q.select({
    guardianName: sql<string | null>`${users.name}`.as('guardian_name'),
    guardianPhone: sql<string | null>`${users.phone}`.as('guardian_phone'),
    guardianRelation: sql<string | null>`${guardians.relation}`.as('guardian_relation'),
  }).from(guardians).innerJoin(users, eq(users.id, guardians.userId))
    .where(eq(guardians.studentId, students.id)).orderBy(desc(guardians.isPrimary), asc(guardians.relation)).limit(1).as('pg');
  const owed = (status: SQL) => sql<number>`coalesce(${q.select({ total: sql`sum(${balance})` }).from(invoices).where(and(eq(invoices.studentId, students.id), status))}, 0)`.mapWith(Number);
  return q.select({
    id: students.id, admissionNo: students.admissionNo, firstName: students.firstName, lastName: students.lastName, gender: students.gender,
    dob: students.dob, rollNo: students.rollNo, status: students.status, admittedOn: students.admittedOn, bloodGroup: students.bloodGroup,
    address: students.address, category: students.category, apaarId: students.apaarId, pen: students.pen, previousSchool: students.previousSchool,
    classId: students.classId, sectionId: students.sectionId, className: classes.name, sectionName: sections.name, classTeacherId: sections.classTeacherId,
    guardianName: first.guardianName, guardianPhone: first.guardianPhone, guardianRelation: first.guardianRelation,
    duePaise: owed(inArray(invoices.status, OPEN)),
    overduePaise: owed(eq(invoices.status, 'overdue')),
  }).from(students)
    .innerJoin(classes, eq(classes.id, students.classId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .leftJoinLateral(first, sql`true`)
    .$dynamic();
}

/** Counts of attendance marks by kind. */
export const attendanceCounts = {
  days: sql<number>`count(*)::int`,
  present: sql<number>`count(*) filter (where ${attendance.status} = 'P')::int`,
  absent: sql<number>`count(*) filter (where ${attendance.status} = 'A')::int`,
  late: sql<number>`count(*) filter (where ${attendance.status} = 'L')::int`,
  halfDay: sql<number>`count(*) filter (where ${attendance.status} = 'H')::int`,
};

/** Counts for one student in the current academic year. */
export async function yearAttendance(tx: Tx, studentId: string) {
  const [row] = await orm(tx).select(attendanceCounts).from(attendance)
    .innerJoin(academicYears, and(eq(academicYears.isCurrent, true), between(attendance.date, academicYears.startsOn, academicYears.endsOn)))
    .where(eq(attendance.studentId, studentId));
  return row!;
}

async function classOfSection(tx: Tx, sectionId: string) {
  const [s] = await orm(tx).select({ classId: sections.classId }).from(sections).where(eq(sections.id, sectionId));
  if (!s) throw badRequest('Section not found.');
  return s.classId;
}

/** Refuses one more active student than the school's plan allows. */
async function assertRoomForStudent(tx: Tx, schoolId: string) {
  const [plan] = await report<{ limit: number | null }>(tx, sql`select app_student_limit() as limit`);
  const limit = plan!.limit;
  if (!limit) return;
  // One at a time per school, so two admissions cannot both take the last place.
  await report(tx, sql`select pg_advisory_xact_lock(hashtext('students'), hashtext(${schoolId}))`);
  const n = await orm(tx).$count(students, and(eq(students.schoolId, schoolId), eq(students.status, 'active')));
  if (n >= limit) throw new AppError(402, 'PLAN_LIMIT', `Your plan allows ${limit} active students. Change the plan under Plan & billing to add more.`);
}

export async function createStudent(tx: Tx, schoolId: string, input: StudentInput, guardians: GuardianInput[]) {
  await assertRoomForStudent(tx, schoolId);
  const classId = await classOfSection(tx, input.sectionId);
  const [created] = await orm(tx).insert(students).values({
    schoolId, admissionNo: input.admissionNo.trim(), firstName: input.firstName.trim(), lastName: input.lastName?.trim() ?? '', gender: input.gender,
    dob: input.dob ?? null, classId, sectionId: input.sectionId, rollNo: input.rollNo ?? null, bloodGroup: input.bloodGroup ?? null,
    address: input.address ?? null, admittedOn: input.admittedOn ?? sql`current_date`, category: input.category || null,
    apaarId: input.apaarId || null, pen: input.pen || null, previousSchool: input.previousSchool || null,
  }).returning({ id: students.id });
  const st = created!;
  for (const [i, g] of guardians.entries()) await linkGuardian(tx, schoolId, st.id, { ...g, isPrimary: g.isPrimary ?? i === 0 });
  return st.id;
}

export async function updateStudent(tx: Tx, id: string, input: StudentInput & { status: 'active' | 'inactive' | 'alumni' }) {
  const classId = await classOfSection(tx, input.sectionId);
  // Bringing a student back counts like admitting one.
  const q = orm(tx);
  const [before] = await q.select({ status: students.status, schoolId: students.schoolId }).from(students).where(eq(students.id, id));
  if (before && before.status !== 'active' && input.status === 'active') await assertRoomForStudent(tx, before.schoolId);
  // A column left out of the request keeps its value (Drizzle skips undefined).
  const optional = (v: string | null | undefined) => (v === undefined ? undefined : v || null);
  const [st] = await q.update(students).set({
    admissionNo: input.admissionNo.trim(), firstName: input.firstName.trim(), lastName: input.lastName?.trim() ?? '', gender: input.gender,
    dob: input.dob ?? null, classId, sectionId: input.sectionId, rollNo: input.rollNo ?? null, bloodGroup: input.bloodGroup ?? null,
    address: input.address ?? null, status: input.status, category: optional(input.category), apaarId: optional(input.apaarId),
    pen: optional(input.pen), previousSchool: optional(input.previousSchool),
  }).where(eq(students.id, id)).returning({ id: students.id });
  if (!st) throw notFound('Student');
  return st.id;
}

/**
 * Links a guardian to a student. A guardian is a user with the parent role, found by
 * phone within the school — so siblings share one parent login automatically.
 */
export async function linkGuardian(tx: Tx, schoolId: string, studentId: string, g: GuardianInput) {
  const phone = normalizePhone(g.phone);
  if (!/^\+91\d{10}$/.test(phone)) throw badRequest(`Guardian phone "${g.phone}" is not a valid 10-digit mobile number.`);
  const q = orm(tx);
  let [user] = await q.select({ id: users.id }).from(users).where(and(eq(users.schoolId, schoolId), eq(users.phone, phone)));
  const isNew = !user;
  if (!user) {
    const [role] = await q.select({ id: roles.id }).from(roles).where(eq(roles.key, PARENT_ROLE));
    [user] = await q.insert(users).values({ schoolId, roleId: role!.id, name: g.name.trim(), phone, email: g.email?.toLowerCase() || null })
      .returning({ id: users.id });
  }
  if (g.isPrimary) await q.update(guardians).set({ isPrimary: false }).where(eq(guardians.studentId, studentId));
  const link_ = { relation: g.relation, isPrimary: g.isPrimary ?? false };
  const [link] = await q.insert(guardians).values({ schoolId, studentId, userId: user!.id, ...link_ })
    .onConflictDoUpdate({ target: [guardians.studentId, guardians.userId], set: link_ })
    .returning({ id: guardians.id });
  if (isNew) {
    const [child] = await q.select({ firstName: students.firstName }).from(students).where(eq(students.id, studentId));
    await queueParentSms(tx, schoolId, 'welcome', [user!.id], { student: child!.firstName });
  }
  return link!.id;
}

export async function getStudent(tx: Tx, id: string) {
  const [st] = await studentRows(tx).where(eq(students.id, id));
  if (!st) throw notFound('Student');
  const q = orm(tx);
  const family = await q.select({
    id: guardians.id, relation: guardians.relation, isPrimary: guardians.isPrimary, userId: sql<string>`${users.id}`,
    name: users.name, phone: users.phone, email: users.email, lastLoginAt: users.lastLoginAt,
  }).from(guardians).innerJoin(users, eq(users.id, guardians.userId)).where(eq(guardians.studentId, id))
    .orderBy(desc(guardians.isPrimary), asc(users.name));
  const recentAttendance = await q.select({ date: attendance.date, status: attendance.status, remark: attendance.remark })
    .from(attendance).where(eq(attendance.studentId, id)).orderBy(desc(attendance.date)).limit(30);
  const bills = await q.select({
    id: invoices.id, number: invoices.number, periodLabel: invoices.periodLabel, dueDate: invoices.dueDate, status: invoices.status,
    totalPaise: sql<number>`${invoices.subtotalPaise} + ${invoices.lateFeePaise} - ${invoices.discountPaise}`.mapWith(Number),
    paidPaise: invoices.paidPaise,
  }).from(invoices).where(eq(invoices.studentId, id)).orderBy(desc(invoices.issueDate)).limit(24);
  return { ...st, guardians: family, attendance: await yearAttendance(tx, id), recentAttendance, invoices: bills };
}
