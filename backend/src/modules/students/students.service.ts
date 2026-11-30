import type { Tx } from '../../core/db.js';
import { AppError, badRequest, notFound } from '../../core/errors.js';
import { PARENT_ROLE } from '../../core/permissions.js';
import { normalizePhone } from '../auth/auth.service.js';
import { queueParentSms } from '../../jobs/parentsms.js';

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
  name: 'st.first_name, st.last_name',
  admission: 'st.admission_no',
  class: 'c.grade, se.name, st.roll_no',
  recent: 'st.created_at desc',
} as const;

/** SQL fragment for list filters — shared by the list endpoint and CSV export. */
export function studentWhere(tx: Tx, f: StudentFilters) {
  const like = f.q ? `%${f.q.trim()}%` : null;
  return tx`
    true
    ${like ? tx`and (st.first_name || ' ' || st.last_name ilike ${like} or st.admission_no ilike ${like}
                   or exists (select 1 from guardians g join users gu on gu.id = g.user_id
                              where g.student_id = st.id and (${f.phoneSearch === false ? tx`false` : tx`gu.phone ilike ${like}`} or gu.name ilike ${like})))` : tx``}
    ${f.classId ? tx`and st.class_id = ${f.classId}` : tx``}
    ${f.sectionId ? tx`and st.section_id = ${f.sectionId}` : tx``}
    ${f.status ? tx`and st.status = ${f.status}` : tx``}
    ${f.gender ? tx`and st.gender = ${f.gender}` : tx``}
    ${f.hasDues ? tx`and exists (select 1 from invoices i where i.student_id = st.id and i.status in ('due','partial','overdue'))` : tx``}`;
}

/** Common columns for student rows in lists and exports. */
export function studentSelect(tx: Tx) {
  return tx`
    st.id, st.admission_no, st.first_name, st.last_name, st.gender, st.dob, st.roll_no, st.status, st.admitted_on,
    st.blood_group, st.address, st.category, st.apaar_id, st.pen, st.previous_school, st.class_id, st.section_id, c.name as class_name, se.name as section_name, se.class_teacher_id,
    pg.name as guardian_name, pg.phone as guardian_phone, pg.relation as guardian_relation,
    coalesce((select sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise)
              from invoices i where i.student_id = st.id and i.status in ('due','partial','overdue')), 0) as due_paise,
    coalesce((select sum(i.subtotal_paise + i.late_fee_paise - i.discount_paise - i.paid_paise)
              from invoices i where i.student_id = st.id and i.status = 'overdue'), 0) as overdue_paise`;
}

export function studentFrom(tx: Tx) {
  return tx`
    students st
    join classes c on c.id = st.class_id
    join sections se on se.id = st.section_id
    left join lateral (
      select gu.name, gu.phone, g.relation from guardians g join users gu on gu.id = g.user_id
      where g.student_id = st.id order by g.is_primary desc, g.relation limit 1
    ) pg on true`;
}

async function classOfSection(tx: Tx, sectionId: string) {
  const [s] = await tx<{ classId: string }[]>`select class_id from sections where id = ${sectionId}`;
  if (!s) throw badRequest('Section not found.');
  return s.classId;
}

/** Refuses one more active student than the school's plan allows. */
async function assertRoomForStudent(tx: Tx, schoolId: string) {
  const [{ limit }] = await tx<{ limit: number | null }[]>`select app_student_limit() as limit`;
  if (!limit) return;
  // One at a time per school, so two admissions cannot both take the last place.
  await tx`select pg_advisory_xact_lock(hashtext('students'), hashtext(${schoolId}))`;
  const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from students where school_id = ${schoolId} and status = 'active'`;
  if (n >= limit) throw new AppError(402, 'PLAN_LIMIT', `Your plan allows ${limit} active students. Change the plan under Plan & billing to add more.`);
}

export async function createStudent(tx: Tx, schoolId: string, input: StudentInput, guardians: GuardianInput[]) {
  await assertRoomForStudent(tx, schoolId);
  const classId = await classOfSection(tx, input.sectionId);
  const [st] = await tx<{ id: string }[]>`
    insert into students (school_id, admission_no, first_name, last_name, gender, dob, class_id, section_id, roll_no, blood_group, address, admitted_on, category, apaar_id, pen, previous_school)
    values (${schoolId}, ${input.admissionNo.trim()}, ${input.firstName.trim()}, ${input.lastName?.trim() ?? ''}, ${input.gender},
            ${input.dob ?? null}, ${classId}, ${input.sectionId}, ${input.rollNo ?? null}, ${input.bloodGroup ?? null},
            ${input.address ?? null}, ${input.admittedOn ?? tx`current_date`}, ${input.category || null}, ${input.apaarId || null}, ${input.pen || null}, ${input.previousSchool || null})
    returning id`;
  for (const [i, g] of guardians.entries()) await linkGuardian(tx, schoolId, st.id, { ...g, isPrimary: g.isPrimary ?? i === 0 });
  return st.id;
}

export async function updateStudent(tx: Tx, id: string, input: StudentInput & { status: 'active' | 'inactive' | 'alumni' }) {
  const classId = await classOfSection(tx, input.sectionId);
  // Bringing a student back counts like admitting one.
  const [before] = await tx<{ status: string; schoolId: string }[]>`select status, school_id from students where id = ${id}`;
  if (before && before.status !== 'active' && input.status === 'active') await assertRoomForStudent(tx, before.schoolId);
  const [st] = await tx`
    update students set admission_no = ${input.admissionNo.trim()}, first_name = ${input.firstName.trim()},
      last_name = ${input.lastName?.trim() ?? ''}, gender = ${input.gender}, dob = ${input.dob ?? null}, class_id = ${classId},
      section_id = ${input.sectionId}, roll_no = ${input.rollNo ?? null}, blood_group = ${input.bloodGroup ?? null},
      address = ${input.address ?? null}, status = ${input.status},
      category = ${input.category === undefined ? tx`category` : input.category || null},
      apaar_id = ${input.apaarId === undefined ? tx`apaar_id` : input.apaarId || null},
      pen = ${input.pen === undefined ? tx`pen` : input.pen || null},
      previous_school = ${input.previousSchool === undefined ? tx`previous_school` : input.previousSchool || null}
    where id = ${id} returning id`;
  if (!st) throw notFound('Student');
  return st.id as string;
}

/**
 * Links a guardian to a student. A guardian is a user with the parent role, found by
 * phone within the school — so siblings share one parent login automatically.
 */
export async function linkGuardian(tx: Tx, schoolId: string, studentId: string, g: GuardianInput) {
  const phone = normalizePhone(g.phone);
  if (!/^\+91\d{10}$/.test(phone)) throw badRequest(`Guardian phone "${g.phone}" is not a valid 10-digit mobile number.`);
  let [user] = await tx<{ id: string }[]>`select id from users where school_id = ${schoolId} and phone = ${phone}`;
  const isNew = !user;
  if (!user) {
    const [role] = await tx<{ id: string }[]>`select id from roles where key = ${PARENT_ROLE}`;
    [user] = await tx<{ id: string }[]>`
      insert into users (school_id, role_id, name, phone, email)
      values (${schoolId}, ${role.id}, ${g.name.trim()}, ${phone}, ${g.email?.toLowerCase() || null}) returning id`;
  }
  if (g.isPrimary) await tx`update guardians set is_primary = false where student_id = ${studentId}`;
  const [link] = await tx<{ id: string }[]>`
    insert into guardians (school_id, student_id, user_id, relation, is_primary)
    values (${schoolId}, ${studentId}, ${user.id}, ${g.relation}, ${g.isPrimary ?? false})
    on conflict (student_id, user_id) do update set relation = excluded.relation, is_primary = excluded.is_primary
    returning id`;
  if (isNew) {
    const [child] = await tx<{ firstName: string }[]>`select first_name from students where id = ${studentId}`;
    await queueParentSms(tx, schoolId, 'welcome', [user!.id], { student: child!.firstName });
  }
  return link.id;
}

export async function getStudent(tx: Tx, id: string) {
  const [st] = await tx<any[]>`select ${studentSelect(tx)} from ${studentFrom(tx)} where st.id = ${id}`;
  if (!st) throw notFound('Student');
  const guardians = await tx`
    select g.id, g.relation, g.is_primary, u.id as user_id, u.name, u.phone, u.email, u.last_login_at
    from guardians g join users u on u.id = g.user_id where g.student_id = ${id} order by g.is_primary desc, u.name`;
  const [attendance] = await tx<any[]>`
    select count(*)::int as days,
           count(*) filter (where status = 'P')::int as present,
           count(*) filter (where status = 'A')::int as absent,
           count(*) filter (where status = 'L')::int as late,
           count(*) filter (where status = 'H')::int as half_day
    from attendance a join academic_years y on y.is_current and a.date between y.starts_on and y.ends_on
    where a.student_id = ${id}`;
  const recentAttendance = await tx`select date, status, remark from attendance where student_id = ${id} order by date desc limit 30`;
  const invoices = await tx`
    select id, number, period_label, due_date, status, subtotal_paise + late_fee_paise - discount_paise as total_paise, paid_paise
    from invoices where student_id = ${id} order by issue_date desc limit 24`;
  return { ...st, guardians, attendance, recentAttendance, invoices };
}
