import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { dateText } from '../../core/pdfdesign.js';
import { classes, guardians, roles, sections, students, users } from '../../db/schema.js';
import type { CardPerson } from './cards.pdf.js';

export type Person = Omit<CardPerson, 'photo'> & { id: string };

const phoneText = (phone: string | null) => phone?.replace(/^\+91/, '') ?? null;

/** The active students of a section, in roll order, with everything a card may show. */
export async function sectionStudents(tx: Tx, sectionId: string): Promise<Person[]> {
  const q = orm(tx);
  const first = q.select({ guardian: sql<string | null>`${users.name}`.as('guardian_name'), phone: sql<string | null>`${users.phone}`.as('guardian_phone') })
    .from(guardians).innerJoin(users, eq(users.id, guardians.userId))
    .where(eq(guardians.studentId, students.id)).orderBy(desc(guardians.isPrimary)).limit(1).as('pg');
  const rows = await q.select({
    id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNo: students.rollNo,
    dob: students.dob, bloodGroup: students.bloodGroup, address: students.address, className: classes.name, sectionName: sections.name,
    guardian: first.guardian, phone: first.phone,
  }).from(students)
    .innerJoin(classes, eq(classes.id, students.classId))
    .innerJoin(sections, eq(sections.id, students.sectionId))
    .leftJoinLateral(first, sql`true`)
    .where(and(eq(students.sectionId, sectionId), eq(students.status, 'active')))
    .orderBy(sql`${students.rollNo} nulls last`, asc(students.firstName));
  return rows.map((s) => ({
    id: s.id,
    name: `${s.firstName} ${s.lastName}`.trim(),
    code: s.admissionNo,
    facts: {
      class: `${s.className} - ${s.sectionName}`, rollNo: s.rollNo === null ? null : String(s.rollNo), admissionNo: s.admissionNo,
      dob: s.dob ? dateText(`${s.dob}T12:00:00+05:30`) : null, blood: s.bloodGroup, parent: s.guardian, phone: phoneText(s.phone), address: s.address,
    },
  }));
}

/** Everyone who works at the school and can sign in (parents are not staff). */
export async function staffPeople(tx: Tx, schoolId: string): Promise<Person[]> {
  const rows = await orm(tx).select({ id: users.id, name: users.name, designation: users.designation, role: roles.name, phone: users.phone, email: users.email })
    .from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.schoolId, schoolId), eq(users.status, 'active'), ne(roles.key, 'parent')))
    .orderBy(asc(users.name));
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    code: `STAFF-${u.id.slice(0, 8).toUpperCase()}`,
    facts: { designation: u.designation, role: u.role, phone: phoneText(u.phone), email: u.email },
  }));
}
