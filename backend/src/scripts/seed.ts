/**
 * Demo data: one platform admin and two schools (Varanasi + Lucknow) with staff, ~700 students,
 * guardians, months of attendance, fee structure, invoices, payments, circulars and notifications.
 * Dates are generated relative to "today", so the demo always looks current.
 * Deterministic (seeded random), so every run produces the same school.
 *
 *   npm run db:seed            (refuses if data exists)
 *   npm run db:seed -- --force (wipes all tenant data first)
 */
import postgres from 'postgres';
import { assertSafeToErase } from '../core/dbguard.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { loadConfig } from '../config.js';
import { SYSTEM_ROLES } from '../core/permissions.js';
import { addDays, todayIn } from '../core/util.js';
import { headsDueInMonth, lateFeeFor } from '../modules/fees/fees.domain.js';
import { CBSE_GRADING } from '../modules/exams/grading.domain.js';

export const DEMO_PASSWORD = 'Demo@123';

// ── Deterministic random ───────────────────────────────────────────────────
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = rng(20261128);
const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
const chance = (p: number) => rand() < p;
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const BOYS = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan', 'Shaurya', 'Atharv', 'Advik', 'Pranav', 'Rudra', 'Kabir', 'Dhruv', 'Ansh', 'Yash', 'Harsh', 'Aryan', 'Kartik', 'Dev', 'Ritvik', 'Om', 'Laksh', 'Parth', 'Shivansh', 'Tanmay', 'Aniket', 'Utkarsh', 'Abhay', 'Nikhil', 'Rohan', 'Siddharth', 'Kunal'];
const GIRLS = ['Saanvi', 'Aanya', 'Aadhya', 'Ananya', 'Pari', 'Diya', 'Myra', 'Sara', 'Ira', 'Anika', 'Navya', 'Kiara', 'Riya', 'Avni', 'Prisha', 'Siya', 'Kavya', 'Ishita', 'Tanvi', 'Nandini', 'Shreya', 'Khushi', 'Pihu', 'Radhika', 'Vaishnavi', 'Anushka', 'Mahi', 'Sneha', 'Aditi', 'Palak', 'Muskan', 'Janvi', 'Trisha', 'Mansi', 'Gauri', 'Kritika'];
const SURNAMES = ['Sharma', 'Verma', 'Gupta', 'Singh', 'Yadav', 'Mishra', 'Pandey', 'Tiwari', 'Srivastava', 'Maurya', 'Chaurasia', 'Jaiswal', 'Kesarwani', 'Dubey', 'Tripathi', 'Upadhyay', 'Rai', 'Patel', 'Agrawal', 'Khan', 'Ansari', 'Kushwaha', 'Chauhan', 'Shukla', 'Dwivedi', 'Pathak', 'Saxena', 'Rastogi', 'Bajpai', 'Awasthi'];
const FATHERS = ['Rakesh', 'Sanjay', 'Manoj', 'Rajesh', 'Anil', 'Sunil', 'Vinod', 'Ashok', 'Pankaj', 'Deepak', 'Amit', 'Vikas', 'Ravi', 'Alok', 'Santosh', 'Ajay', 'Pradeep', 'Dinesh', 'Mukesh', 'Ramesh', 'Arvind', 'Neeraj', 'Sachin', 'Rohit'];
const MOTHERS = ['Sunita', 'Neha', 'Pooja', 'Anjali', 'Rekha', 'Kavita', 'Priyanka', 'Seema', 'Shalini', 'Meena', 'Rashmi', 'Archana', 'Nisha', 'Swati', 'Preeti', 'Ritu', 'Mamta', 'Sarita', 'Geeta', 'Jyoti'];
const STAFF_FIRST = ['Priya', 'Anita', 'Rahul', 'Suresh', 'Kiran', 'Meera', 'Vandana', 'Alka', 'Sushma', 'Ramesh', 'Deepa', 'Nidhi', 'Shikha', 'Gaurav', 'Sarika', 'Manish', 'Poonam', 'Rajni', 'Vivek', 'Asha', 'Pratibha', 'Sangeeta', 'Abhishek', 'Ruchi', 'Mohit', 'Sonal', 'Hemant', 'Usha'];
const LOCALITIES_VNS = ['Lanka', 'Sigra', 'Bhelupur', 'Mahmoorganj', 'Sarnath', 'Shivpur', 'Pandeypur', 'Cantt', 'Assi', 'Godowlia', 'Nadesar', 'Chitaipur', 'Sundarpur', 'Paharia'];
const LOCALITIES_LKO = ['Gomti Nagar', 'Indira Nagar', 'Aliganj', 'Hazratganj', 'Mahanagar', 'Deva Road', 'Chinhat', 'Vikas Nagar', 'Jankipuram'];
const BLOOD = ['A+', 'B+', 'O+', 'AB+', 'A-', 'B-', 'O-', 'AB-'] as const;

const CLASSES = [
  { name: 'Nursery', grade: -2, sections: ['A'] }, { name: 'LKG', grade: -1, sections: ['A'] }, { name: 'UKG', grade: 0, sections: ['A'] },
  ...Array.from({ length: 10 }, (_, i) => ({ name: `Class ${i + 1}`, grade: i + 1, sections: ['A', 'B'] })),
];

function tuitionFor(grade: number) {
  if (grade <= 0) return 1800;
  if (grade <= 5) return 2100 + grade * 100;
  if (grade <= 8) return 2900 + (grade - 6) * 150;
  return 3600 + (grade - 9) * 300;
}

interface SchoolSpec {
  code: string; name: string; city: string; state: string; address: string; phone: string; email: string; domain: string;
  classes: typeof CLASSES; studentsPerSection: [number, number]; localities: string[]; brand: string;
}

const SCHOOLS: SchoolSpec[] = [
  {
    code: 'KVP-VNS', name: 'Kashi Vidya Peeth Public School', city: 'Varanasi', state: 'Uttar Pradesh',
    address: 'NH-19, Lanka, Varanasi 221005', phone: '+91 542 236 0101', email: 'office@kvp.school', domain: 'kvp.school',
    classes: CLASSES, studentsPerSection: [22, 30], localities: LOCALITIES_VNS, brand: '#2D5BFF',
  },
  {
    code: 'GVC-LKO', name: 'Gomti Valley Convent School', city: 'Lucknow', state: 'Uttar Pradesh',
    address: 'Deva Road, Chinhat, Lucknow 226028', phone: '+91 522 401 2020', email: 'office@gvc.school', domain: 'gvc.school',
    classes: CLASSES.filter((c) => c.grade >= 1 && c.grade <= 5).map((c) => ({ ...c, sections: ['A'] })),
    studentsPerSection: [18, 26], localities: LOCALITIES_LKO, brand: '#0E9F6E',
  },
];

/** The sibling parent account that exists in both schools (shows the profile chooser). */
export const DEMO_PARENT_PHONE = '+919876500001';

async function bulkInsert(sql: postgres.Sql, table: string, rows: Record<string, unknown>[], chunk = 1000) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    await sql`insert into ${sql(table)} ${sql(part as any)}`;
  }
}

function academicYearOf(today: string) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return { name: `${start}-${String((start + 1) % 100).padStart(2, '0')}`, startsOn: `${start}-04-01`, endsOn: `${start + 1}-03-31`, startYear: start };
}

/** A payment time on the given day (never in the future for today's payments). */
function paidAtFor(date: string, today: string) {
  if (date === today) return new Date(Date.now() - int(5, 300) * 60_000).toISOString();
  return `${date}T${String(int(3, 12)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00Z`;
}

const monthName = (m: number) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];

export async function seed(databaseUrl: string, opts: { force?: boolean; log?: boolean; scale?: number } = {}) {
  rand = rng(20261128);
  const log = (m: string) => opts.log !== false && console.log(m);
  // Demo accounts have a published password, and --force removes what is there.
  assertSafeToErase(databaseUrl, 'load demo data');
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  const scale = opts.scale ?? 1;
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const today = todayIn('Asia/Kolkata');
  const ay = academicYearOf(today);

  try {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from schools`;
    if (n > 0 && !opts.force) throw new Error('Database already has data. Run with --force to wipe and re-seed.');

    await sql.begin(async (sql) => {
      if (opts.force) {
        await sql`truncate schools, users, refresh_tokens, otp_codes, audit_log, outbox restart identity cascade`;
      }
      await sql`insert into users (name, email, password_hash, is_platform_admin, designation)
                values ('Ethersoftex Platform Admin', 'admin@ethersoftex.org', ${passwordHash}, true, 'Platform Administrator')`;
      log('✓ platform admin  admin@ethersoftex.org');

      for (const [si, spec] of SCHOOLS.entries()) {
        await seedSchool(sql as unknown as postgres.Sql, spec, si === 0, { passwordHash, today, ay, scale, log });
      }
    });
  } finally {
    await sql.end();
  }
}

async function seedSchool(
  sql: postgres.Sql, spec: SchoolSpec, isMain: boolean,
  ctx: { passwordHash: string; today: string; ay: ReturnType<typeof academicYearOf>; scale: number; log: (m: string) => void },
) {
  const { passwordHash, today, ay } = ctx;
  const [school] = await sql<{ id: string }[]>`
    insert into schools (code, name, board, city, state, address, phone, email, brand_color, plan)
    values (${spec.code}, ${spec.name}, 'CBSE', ${spec.city}, ${spec.state}, ${spec.address}, ${spec.phone}, ${spec.email}, ${spec.brand}, ${isMain ? 'premium' : 'standard'})
    returning id`;
  const schoolId = school.id;

  const roles: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const [row] = await sql<{ id: string }[]>`insert into roles (school_id, key, name, description, permissions, is_system)
      values (${schoolId}, ${r.key}, ${r.name}, ${r.description}, ${r.permissions}, true) returning id`;
    roles[r.key] = row.id;
  }
  // A custom role, to show the role editor with something school-made.
  await sql`insert into roles (school_id, key, name, description, permissions)
    values (${schoolId}, 'front_office', 'Front Office', 'Admissions desk: adds students and reads circulars.',
            ${['dashboard.read', 'academics.read', 'students.read', 'students.write', 'circulars.read']})`;

  const [year] = await sql<{ id: string }[]>`insert into academic_years (school_id, name, starts_on, ends_on, is_current)
    values (${schoolId}, ${ay.name}, ${ay.startsOn}, ${ay.endsOn}, true) returning id`;
  await sql`insert into academic_years (school_id, name, starts_on, ends_on) values (${schoolId}, ${`${ay.startYear - 1}-${String(ay.startYear % 100).padStart(2, '0')}`}, ${`${ay.startYear - 1}-04-01`}, ${`${ay.startYear}-03-31`})`;

  await sql`insert into settings (school_id, key, value) values (${schoolId}, 'branding.primary_color', ${sql.json(spec.brand)})`;

  // ── Staff ──────────────────────────────────────────────────────────────
  const d = spec.domain;
  const staff = async (name: string, email: string, role: string, designation: string, phone: string | null) => {
    const [u] = await sql<{ id: string }[]>`
      insert into users (school_id, role_id, name, email, phone, password_hash, designation, last_login_at)
      values (${schoolId}, ${roles[role]}, ${name}, ${email}, ${phone}, ${passwordHash}, ${designation}, now() - make_interval(hours => ${int(1, 72)}))
      returning id`;
    return u.id;
  };
  const adminId = await staff(isMain ? 'Rajiv Mehrotra' : 'Sister Mary Joseph', `admin@${d}`, 'school_admin', 'School Administrator', null);
  await staff(isMain ? 'Dr. Shashi Kant Tripathi' : 'Mrs. Rekha Saxena', `principal@${d}`, 'principal', 'Principal', null);
  const accountantId = await staff(isMain ? 'Alok Kesarwani' : 'Pankaj Bajpai', `accounts@${d}`, 'accountant', 'Accountant', null);
  // Counselling is private (the admin role cannot read it), so the demo has a counsellor login to try it.
  await staff(isMain ? 'Ms. Neha Kapoor' : 'Mrs. Anita Dsouza', `counsellor@${d}`, 'counsellor', 'School Counsellor', null);

  // ── Classes, sections, class teachers ─────────────────────────────────
  const sections: { id: string; classId: string; grade: number; className: string; name: string; teacherId: string }[] = [];
  const classIds: Record<string, string> = {};
  let t = 0;
  for (const c of spec.classes) {
    const [cls] = await sql<{ id: string }[]>`insert into classes (school_id, name, grade) values (${schoolId}, ${c.name}, ${c.grade}) returning id`;
    classIds[c.name] = cls.id;
    for (const s of c.sections) {
      const first = isMain && t === 0 ? 'Priya' : STAFF_FIRST[(t + (isMain ? 0 : 11)) % STAFF_FIRST.length];
      const last = isMain && t === 0 ? 'Verma' : SURNAMES[(t * 7 + (isMain ? 3 : 5)) % SURNAMES.length];
      const female = !['Rahul', 'Suresh', 'Ramesh', 'Gaurav', 'Manish', 'Vivek', 'Abhishek', 'Mohit', 'Hemant'].includes(first);
      const teacherEmail = isMain && t === 0 ? `teacher@${d}` : `${first}.${last}${t}@${d}`.toLowerCase();
      const teacherId = await staff(`${female ? 'Ms.' : 'Mr.'} ${first} ${last}`, teacherEmail, 'teacher', 'Class Teacher', `+9198390${String(10000 + t + (isMain ? 0 : 500)).slice(-5)}`);
      const [sec] = await sql<{ id: string }[]>`insert into sections (school_id, class_id, name, room, class_teacher_id, capacity)
        values (${schoolId}, ${cls.id}, ${s}, ${`${c.grade <= 0 ? 'P' : c.grade}${s}-${100 + t}`}, ${teacherId}, 35) returning id`;
      sections.push({ id: sec.id, classId: cls.id, grade: c.grade, className: c.name, name: s, teacherId });
      t++;
    }
  }
  // Teacher in demo: Ms. Priya Verma is class teacher of the first section; give her a second (subject) login-free view via mark_any? No — keep realistic.

  // ── Students & guardians ──────────────────────────────────────────────
  const parentRole = roles.parent;
  const students: { id: string; sectionId: string; classId: string; grade: number; firstName: string; propensity: number; payer: 'good' | 'late' | 'defaulter' }[] = [];
  const guardianRows: Record<string, unknown>[] = [];
  const parentByPhone = new Map<string, string>();
  let admission = isMain ? 2014 : 501;
  let phoneSeq = isMain ? 100 : 7000;

  const parentUser = async (name: string, phone: string, email: string | null) => {
    const existing = parentByPhone.get(phone);
    if (existing) return existing;
    const [u] = await sql<{ id: string }[]>`
      insert into users (school_id, role_id, name, phone, email, password_hash, last_login_at)
      values (${schoolId}, ${parentRole}, ${name}, ${phone}, ${email}, ${passwordHash}, ${chance(0.6) ? sql`now() - make_interval(hours => ${int(1, 400)})` : null})
      returning id`;
    parentByPhone.set(phone, u.id);
    return u.id;
  };

  for (const sec of sections) {
    const count = Math.round(int(spec.studentsPerSection[0], spec.studentsPerSection[1]) * ctx.scale);
    const rows: { first: string; last: string; gender: 'M' | 'F' }[] = [];
    for (let i = 0; i < count; i++) {
      const gender = chance(0.52) ? 'M' : 'F';
      rows.push({ first: pick(gender === 'M' ? BOYS : GIRLS), last: pick(SURNAMES), gender });
    }
    rows.sort((a, b) => a.first.localeCompare(b.first));
    for (const [i, r] of rows.entries()) {
      const ageYears = sec.grade + 5;
      const dob = `${Number(today.slice(0, 4)) - ageYears - (chance(0.4) ? 1 : 0)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
      // Joined in nursery or a few years later; never in the future.
      const admittedYear = ay.startYear - Math.max(0, sec.grade + 2 - int(0, 3));
      const [st] = await sql<{ id: string }[]>`
        insert into students (school_id, admission_no, first_name, last_name, gender, dob, class_id, section_id, roll_no, blood_group, address, admitted_on)
        values (${schoolId}, ${`${spec.code.slice(0, 3)}/${admittedYear}/${admission++}`}, ${r.first}, ${r.last}, ${r.gender}, ${dob},
                ${sec.classId}, ${sec.id}, ${i + 1}, ${chance(0.8) ? pick(BLOOD) : null},
                ${`${int(1, 220)}, ${pick(spec.localities)}, ${spec.city}`}, ${admittedYear === ay.startYear ? ay.startsOn : `${admittedYear}-04-0${int(1, 9)}`})
        returning id`;
      const u = rand();
      students.push({
        id: st.id, sectionId: sec.id, classId: sec.classId, grade: sec.grade, firstName: r.first,
        propensity: u < 0.07 ? 0.62 + rand() * 0.1 : 0.88 + rand() * 0.11,
        payer: u < 0.9 ? (chance(0.8) ? 'good' : 'late') : 'defaulter',
      });
      const father = `${pick(FATHERS)} ${r.last}`;
      const mother = `${pick(MOTHERS)} ${r.last}`;
      const fatherPhone = `+919${String(810000000 + phoneSeq++ * 37).slice(-9)}`;
      const fId = await parentUser(father, fatherPhone, chance(0.3) ? `${father.split(' ')[0].toLowerCase()}.${r.last.toLowerCase()}${phoneSeq}@gmail.com` : null);
      guardianRows.push({ school_id: schoolId, student_id: st.id, user_id: fId, relation: 'Father', is_primary: true });
      if (chance(0.45)) {
        const mId = await parentUser(mother, `+917${String(510000000 + phoneSeq++ * 41).slice(-9)}`, null);
        guardianRows.push({ school_id: schoolId, student_id: st.id, user_id: mId, relation: 'Mother', is_primary: false });
      }
    }
  }

  // Demo parent: Sunil Maurya with two children in the main school (siblings) and one in the second school.
  {
    const demoParent = await parentUser('Sunil Maurya', DEMO_PARENT_PHONE, isMain ? 'parent@kvp.school' : 'parent@gvc.school');
    const kids = isMain
      ? [students.find((s) => s.grade === 5)!, students.find((s) => s.grade === 2)!]
      : [students.find((s) => s.grade === 3)!];
    for (const [i, k] of kids.entries()) {
      await sql`update students set last_name = 'Maurya', first_name = ${isMain ? ['Aarav', 'Ananya'][i] : 'Ishaan'},
                gender = ${isMain ? ['M', 'F'][i] : 'M'} where id = ${k.id}`;
      k.firstName = isMain ? ['Aarav', 'Ananya'][i] : 'Ishaan';
      k.payer = 'good';
      k.propensity = 0.94;
      const idx = guardianRows.findIndex((g) => g.student_id === k.id && g.relation === 'Father');
      guardianRows[idx] = { school_id: schoolId, student_id: k.id, user_id: demoParent, relation: 'Father', is_primary: true };
    }
    if (isMain) {
      // Leave one December-style dues open for the demo parent so "Pay now" is visible.
      kids[0].payer = 'late';
    }
  }
  await bulkInsert(sql, 'guardians', guardianRows);
  ctx.log(`✓ ${spec.code}: ${sections.length} sections, ${students.length} students, ${parentByPhone.size} parent logins`);

  // ── Holidays ──────────────────────────────────────────────────────────
  const y1 = ay.startYear;
  const holidays = [
    [`${y1}-08-15`, 'Independence Day'], [`${y1}-08-28`, 'Raksha Bandhan'], [`${y1}-09-04`, 'Janmashtami'],
    [`${y1}-10-02`, 'Gandhi Jayanti'], [`${y1}-10-20`, 'Dussehra'], [`${y1}-11-08`, 'Diwali'], [`${y1}-11-09`, 'Govardhan Puja'],
    [`${y1}-11-10`, 'Bhai Dooj'], [`${y1}-11-24`, 'Guru Nanak Jayanti'], [`${y1}-12-25`, 'Christmas'],
    [`${y1 + 1}-01-14`, 'Makar Sankranti'], [`${y1 + 1}-01-26`, 'Republic Day'], [`${y1 + 1}-03-04`, 'Holi'],
  ];
  await bulkInsert(sql, 'holidays', holidays.map(([date, name]) => ({ school_id: schoolId, date, name })));
  const holidaySet = new Set(holidays.map((h) => h[0]));

  // ── Attendance: school days from July (after summer break) or 140 days back, until today ──
  const isSchoolDay = (date: string) => {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const md = date.slice(5);
    return dow !== 0 && !holidaySet.has(date) && !(md >= '05-15' && md <= '06-30');
  };
  let start = addDays(today, -140);
  if (start < ay.startsOn) start = ay.startsOn;
  const attendanceRows: Record<string, unknown>[] = [];
  const markedToday = new Set(sections.filter((_, i) => i % 5 !== 3).map((s) => s.id)); // a few sections not yet marked today
  for (let date = start; date <= today; date = addDays(date, 1)) {
    if (!isSchoolDay(date)) continue;
    for (const st of students) {
      if (date === today && !markedToday.has(st.sectionId)) continue;
      const sec = sections.find((s) => s.id === st.sectionId)!;
      const r = rand();
      const status = r < st.propensity ? (chance(0.04) ? 'L' : 'P') : chance(0.15) ? 'H' : 'A';
      attendanceRows.push({
        school_id: schoolId, student_id: st.id, section_id: st.sectionId, date, status,
        remark: status === 'A' && chance(0.3) ? pick(['Fever', 'Family function', 'Out of station', 'Informed by parent']) : null,
        marked_by: sec.teacherId, marked_at: `${date}T03:${String(int(10, 55)).padStart(2, '0')}:00Z`,
      });
    }
  }
  await bulkInsert(sql, 'attendance', attendanceRows, 2000);
  ctx.log(`✓ ${spec.code}: ${attendanceRows.length} attendance marks`);

  // ── Fees: heads, structure ────────────────────────────────────────────
  const headDefs = [
    { code: 'TUITION', name: 'Tuition Fee', frequency: 'monthly' },
    { code: 'COMPUTER', name: 'Computer Lab', frequency: 'quarterly' },
    { code: 'ACTIVITY', name: 'Activity & Sports', frequency: 'quarterly' },
    { code: 'ANNUAL', name: 'Annual Charges', frequency: 'annual' },
    { code: 'EXAM', name: 'Examination Fee', frequency: 'quarterly' },
    { code: 'ADMISSION', name: 'Admission Fee', frequency: 'one_time' },
  ] as const;
  const heads: Record<string, string> = {};
  for (const h of headDefs) {
    const [row] = await sql<{ id: string }[]>`insert into fee_heads (school_id, name, code, frequency) values (${schoolId}, ${h.name}, ${h.code}, ${h.frequency}) returning id`;
    heads[h.code] = row.id;
  }
  const structure: Record<string, Record<string, number>> = {};
  const structRows: Record<string, unknown>[] = [];
  for (const c of spec.classes) {
    const amounts: Record<string, number> = {
      TUITION: tuitionFor(c.grade) * 100,
      COMPUTER: c.grade >= 1 ? 900 * 100 : 0,
      ACTIVITY: 600 * 100,
      ANNUAL: (c.grade <= 0 ? 4500 : c.grade <= 8 ? 6500 : 8000) * 100,
      EXAM: c.grade >= 1 ? 750 * 100 : 0,
      ADMISSION: 10000 * 100,
    };
    structure[classIds[c.name]] = amounts;
    for (const [code, amt] of Object.entries(amounts)) {
      if (amt > 0) structRows.push({ school_id: schoolId, academic_year_id: year.id, class_id: classIds[c.name], fee_head_id: heads[code], amount_paise: amt });
    }
  }
  await bulkInsert(sql, 'fee_structures', structRows);

  // ── Invoices & payments: monthly periods from April until next month's bill ──
  const periods: { label: string; month: number; year: number; issue: string; due: string }[] = [];
  for (let k = 0; k < 12; k++) {
    const month = ((3 + k) % 12) + 1;
    const year = month >= 4 ? y1 : y1 + 1;
    const due = `${year}-${String(month).padStart(2, '0')}-10`;
    const issue = addDays(due, -15);
    if (issue > today) break;
    periods.push({ label: `${monthName(month)} ${year}`, month, year, issue, due });
  }
  const yr = new Date().getFullYear();
  let invoiceSeq = 0;
  let receiptSeq = 0;
  const invoiceRows: Record<string, unknown>[] = [];
  const lineRows: Record<string, unknown>[] = [];
  const paymentRows: Record<string, unknown>[] = [];
  const methods = ['upi', 'upi', 'upi', 'upi', 'cash', 'cash', 'cash', 'card', 'netbanking', 'cheque'] as const;
  const late = { type: 'flat' as const, value: 100 };

  for (const st of students) {
    for (const [pi, p] of periods.entries()) {
      const amounts = structure[st.classId];
      const lines = headDefs.filter((h) => amounts[h.code] > 0 && headsDueInMonth(h.frequency, p.month));
      const subtotal = lines.reduce((s, l) => s + amounts[l.code], 0);
      const invoiceId = crypto.randomUUID();
      const daysToDue = (Date.parse(p.due) - Date.parse(today)) / 86_400_000;
      const isLast = pi === periods.length - 1;
      const isRecent = pi >= periods.length - 3;
      let paidFraction = 1;
      if (st.payer === 'defaulter' && isRecent) paidFraction = chance(0.25) ? 0.5 : 0;
      else if (st.payer === 'late' && isLast) paidFraction = 0;
      else if (isLast && daysToDue > 0) paidFraction = chance(0.18) ? 1 : 0;
      else if (pi === periods.length - 2 && chance(0.08)) paidFraction = 0;
      const overdue = paidFraction < 1 && daysToDue < -5;
      const lateFee = overdue ? lateFeeFor(subtotal, late.type, late.value) : 0;
      const paid = paidFraction === 1 ? subtotal + lateFee : Math.round(subtotal * paidFraction);
      const status = paid >= subtotal + lateFee ? 'paid' : overdue ? 'overdue' : paid > 0 ? 'partial' : 'due';
      invoiceRows.push({
        id: invoiceId, school_id: schoolId, student_id: st.id, number: `INV-${yr}-${String(++invoiceSeq).padStart(5, '0')}`,
        period_label: p.label, issue_date: p.issue, due_date: p.due, subtotal_paise: subtotal, late_fee_paise: lateFee,
        paid_paise: paid, status, created_at: `${p.issue}T05:00:00Z`,
      });
      for (const l of lines) lineRows.push({ school_id: schoolId, invoice_id: invoiceId, fee_head_id: heads[l.code], description: l.name, amount_paise: amounts[l.code] });
      if (paid > 0) {
        const method = pick(methods);
        let paidOn = addDays(p.issue, st.payer === 'late' ? int(12, 24) : int(1, 16));
        if (paidOn > today) paidOn = today;
        const parts = paidFraction === 1 && chance(0.06) ? [Math.round(paid / 2), paid - Math.round(paid / 2)] : [paid];
        for (const [k, amt] of parts.entries()) {
          const offline = ['cash', 'cheque'].includes(method);
          paymentRows.push({
            school_id: schoolId, invoice_id: invoiceId, student_id: st.id, amount_paise: amt, method,
            gateway: offline ? null : 'mock', gateway_payment_id: offline ? null : `pay_seed_${crypto.randomUUID().slice(0, 18)}`,
            reference: method === 'cheque' ? `CHQ ${int(100000, 999999)}` : null,
            receipt_no: `RCT-${yr}-${String(++receiptSeq).padStart(5, '0')}`,
            received_by: offline ? accountantId : null,
            paid_at: paidAtFor(addDays(paidOn, k * 9 > 0 && addDays(paidOn, k * 9) <= today ? k * 9 : 0), today),
          });
        }
      }
    }
  }
  await bulkInsert(sql, 'invoices', invoiceRows);
  await bulkInsert(sql, 'invoice_lines', lineRows, 2000);
  await bulkInsert(sql, 'payments', paymentRows);
  await sql`insert into counters (school_id, key, value) values (${schoolId}, ${`invoice:${yr}`}, ${invoiceSeq}), (${schoolId}, ${`receipt:${yr}`}, ${receiptSeq})`;
  ctx.log(`✓ ${spec.code}: ${invoiceRows.length} invoices, ${paymentRows.length} payments`);

  // ── Circulars ─────────────────────────────────────────────────────────
  const allClassIds = spec.classes.map((c) => classIds[c.name]);
  const senior = allClassIds.slice(-2); // two highest classes
  const circulars = [
    { d: -1, title: 'Winter uniform from 1 December', body: 'Dear Parents,\n\nStudents should come in the winter uniform (navy blazer, grey trousers/skirt, school sweater) from 1 December. Woollen caps in school colours are allowed.\n\nRegards,\nPrincipal', audience: 'parents', priority: 'important', classes: [] },
    { d: -3, title: 'Parent-Teacher Meeting on Saturday', body: 'The PTM for all classes will be held on Saturday from 9:00 AM to 12:30 PM. Report cards of the half-yearly exams will be shared. Please bring the PTM slip.', audience: 'all', priority: 'important', classes: [] },
    { d: -6, title: 'Practical exam schedule', body: `Practical exams for ${spec.classes.slice(-2).map((c) => c.name).join(' and ')} begin next Monday. The detailed timetable is shared with class teachers. Students must carry their lab record files.`, audience: 'classes', priority: 'normal', classes: senior },
    { d: -9, title: 'Annual Sports Day — volunteers needed', body: 'Annual Sports Day is on the 18th. Parents who would like to volunteer for the event can register with the class teacher by Friday.', audience: 'all', priority: 'normal', classes: [] },
    { d: -14, title: 'Fee payment now available online', body: 'You can now pay school fees from the VidyaOS app using UPI, cards or net banking. A receipt is sent to the app instantly. The fee counter remains open 8:30 AM to 1:30 PM.', audience: 'parents', priority: 'normal', classes: [] },
    { d: -20, title: 'Staff meeting: half-yearly result analysis', body: 'All teachers are requested to attend the staff meeting in the conference room at 2:15 PM on Wednesday. Bring the class-wise result analysis.', audience: 'staff', priority: 'normal', classes: [] },
    { d: -27, title: 'Diwali vacation', body: 'The school will remain closed for Diwali, Govardhan Puja and Bhai Dooj. Classes resume on the following working day. Wishing all families a safe and happy Diwali!', audience: 'all', priority: 'normal', classes: [] },
    { d: -35, title: 'Dengue prevention advisory', body: 'Please make sure children wear full-sleeve clothes and apply mosquito repellent. Do not let water collect near your home. Inform the school if your child has fever.', audience: 'parents', priority: 'urgent', classes: [] },
  ];
  const circularIds: string[] = [];
  for (const c of circulars) {
    const [row] = await sql<{ id: string }[]>`
      insert into circulars (school_id, title, body, audience, class_ids, priority, created_by, published_at, created_at)
      values (${schoolId}, ${c.title}, ${c.body}, ${c.audience}, ${c.classes}, ${c.priority}, ${adminId},
              ${`${addDays(today, c.d)}T04:30:00Z`}, ${`${addDays(today, c.d)}T04:30:00Z`}) returning id`;
    circularIds.push(row.id);
    await sql`insert into circular_reads (circular_id, user_id, school_id) values (${row.id}, ${adminId}, ${schoolId})`;
  }
  // Read receipts: most parents read older circulars.
  const parents = [...parentByPhone.values()];
  const reads: Record<string, unknown>[] = [];
  circularIds.forEach((cid, i) => {
    const rate = Math.min(0.92, 0.35 + i * 0.09);
    for (const p of parents) if (chance(rate)) reads.push({ circular_id: cid, user_id: p, school_id: schoolId, read_at: `${addDays(today, Math.min(0, circulars[i].d + int(0, 2)))}T10:00:00Z` });
  });
  await bulkInsert(sql, 'circular_reads', reads, 2000);

  // Notifications for the demo parent.
  const demoParent = parentByPhone.get(DEMO_PARENT_PHONE)!;
  await bulkInsert(sql, 'notifications', [
    { school_id: schoolId, user_id: demoParent, kind: 'circular', title: '📌 Winter uniform from 1 December', body: 'Students should come in the winter uniform from 1 December.', link: `/circulars/${circularIds[0]}`, created_at: `${addDays(today, -1)}T04:31:00Z` },
    { school_id: schoolId, user_id: demoParent, kind: 'fee.reminder', title: 'Fee reminder', body: 'The latest fee invoice is due on the 10th. Pay online in the app.', link: '/fees', created_at: `${addDays(today, -2)}T05:00:00Z` },
    { school_id: schoolId, user_id: demoParent, kind: 'payment', title: 'Payment received', body: 'Thank you! Your last fee payment was received. Receipt is available in the app.', link: '/fees', read_at: `${addDays(today, -20)}T08:00:00Z`, created_at: `${addDays(today, -20)}T07:00:00Z` },
  ]);

  await seedTimetable(sql, schoolId, sections, today);
  if (isMain) await seedTransport(sql, schoolId, await staff('Ramesh Yadav', `driver@${d}`, 'driver', 'Bus Driver', '+919839055555'), demoParent);
  await seedExams(sql, schoolId, year.id, sections, students, today);

  await sql`insert into audit_log (school_id, user_id, action, entity, meta, created_at)
            values (${schoolId}, ${adminId}, 'school.seeded', 'school', ${sql.json({ students: students.length })}, now() - interval '1 day')`;
}

/** One bus route with three stops. The demo parent's children and a few others ride it. */
async function seedTransport(sql: postgres.Sql, schoolId: string, driverId: string, demoParentId: string) {
  const [route] = await sql<{ id: string }[]>`insert into bus_routes (school_id, name, vehicle_no, driver_id)
    values (${schoolId}, 'Route 1 · Sigra', 'UP65 AB 1234', ${driverId}) returning id`;
  const stops: string[] = [];
  for (const [seq, name] of ['Sigra crossing', 'Rathyatra', 'Mahmoorganj'].entries()) {
    const [stop] = await sql<{ id: string }[]>`insert into bus_stops (school_id, route_id, name, seq) values (${schoolId}, ${route.id}, ${name}, ${seq}) returning id`;
    stops.push(stop.id);
  }
  const mine = await sql<{ id: string }[]>`select student_id as id from guardians where user_id = ${demoParentId}`;
  const others = await sql<{ id: string }[]>`select id from students where school_id = ${schoolId} and status = 'active'
    and id not in (select student_id from guardians where user_id = ${demoParentId}) order by admission_no limit 8`;
  await bulkInsert(sql, 'bus_riders', [...mine, ...others].map((st, i) => ({ student_id: st.id, school_id: schoolId, route_id: route.id, stop_id: stops[i % stops.length] })));
}

/** A published Half Yearly exam with marks, and an Annual exam still waiting for marks. */
async function seedExams(
  sql: postgres.Sql, schoolId: string, yearId: string, sections: { classId: string }[],
  students: { id: string; classId: string }[], today: string,
) {
  const subjects = ['English', 'Hindi', 'Mathematics', 'Science', 'Social Studies'];
  const classes = [...new Set(sections.map((s) => s.classId))];
  const marks: Record<string, unknown>[] = [];
  for (const [name, published] of [['Half Yearly', true], ['Annual', false]] as const) {
    const [exam] = await sql<{ id: string }[]>`
      insert into exams (school_id, academic_year_id, name, status, published_at, grading, created_at)
      values (${schoolId}, ${yearId}, ${name}, ${published ? 'published' : 'draft'},
              ${published ? `${addDays(today, -4)}T06:00:00Z` : null}, ${published ? sql.json(CBSE_GRADING as any) : null},
              ${`${addDays(today, published ? -30 : -2)}T06:00:00Z`}) returning id`;
    for (const classId of classes) {
      for (const [si, subject] of subjects.entries()) {
        const [paper] = await sql<{ id: string }[]>`insert into exam_papers (school_id, exam_id, class_id, subject, max_marks)
          values (${schoolId}, ${exam.id}, ${classId}, ${subject}, 80) returning id`;
        if (!published) continue;
        // Arithmetic, not the shared random generator, so the rest of the demo data stays the same.
        for (const [i, st] of students.filter((s) => s.classId === classId).entries()) {
          marks.push({ school_id: schoolId, paper_id: paper.id, student_id: st.id, marks: 34 + ((i * 7 + si * 11) % 45) });
        }
      }
    }
  }
  await bulkInsert(sql, 'exam_marks', marks, 2000);
}

/** Bell timings, a clash-free weekly timetable and a few homework items per section. */
async function seedTimetable(sql: postgres.Sql, schoolId: string, sections: { id: string; teacherId: string }[], today: string) {
  const bells = [
    ['Period 1', '08:00', '08:45'], ['Period 2', '08:45', '09:30'], ['Period 3', '09:30', '10:15'], ['Lunch break', '10:15', '10:45'],
    ['Period 4', '10:45', '11:30'], ['Period 5', '11:30', '12:15'], ['Period 6', '12:15', '13:00'],
  ];
  const periodIds: string[] = [];
  for (const [i, [label, from, to]] of bells.entries()) {
    const isBreak = label === 'Lunch break';
    const [p] = await sql<{ id: string }[]>`insert into timetable_periods (school_id, number, label, starts_at, ends_at, is_break)
      values (${schoolId}, ${i + 1}, ${label}, ${from}, ${to}, ${isBreak}) returning id`;
    if (!isBreak) periodIds.push(p.id);
  }
  const subjects = ['English', 'Hindi', 'Mathematics', 'Science', 'Social Studies', 'Computer', 'Art', 'Games'];
  const tasks = [
    ['Mathematics', 'Exercise 7.2, questions 1 to 10', 'Show all steps in your notebook.'],
    ['English', 'Write a paragraph: My favourite festival', 'About 120 words.'],
    ['Science', 'Draw and label the parts of a plant', 'Use a sharp pencil. Colour is optional.'],
  ];
  const entries: Record<string, unknown>[] = [];
  const work: Record<string, unknown>[] = [];
  for (const [si, sec] of sections.entries()) {
    for (let day = 1; day <= 6; day++) {
      for (const [pi, periodId] of periodIds.entries()) {
        // For one day and period every section gets a different teacher; period 1 is the class teacher.
        // A school with fewer sections than periods leaves the extra periods without a teacher.
        const teacherId = pi < sections.length ? sections[(si + pi) % sections.length].teacherId : null;
        entries.push({
          school_id: schoolId, section_id: sec.id, period_id: periodId, day,
          subject: subjects[(pi + day + si) % subjects.length], teacher_id: teacherId,
        });
      }
    }
    for (const [i, [subject, title, details]] of tasks.entries()) {
      work.push({
        school_id: schoolId, section_id: sec.id, subject, title, details, due_date: addDays(today, 2 - i),
        created_by: sec.teacherId, created_at: `${addDays(today, -i - 1)}T08:00:00Z`,
      });
    }
  }
  await bulkInsert(sql, 'timetable_entries', entries);
  await bulkInsert(sql, 'homework', work);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const config = loadConfig();
  const t0 = Date.now();
  seed(config.DATABASE_URL, { force: process.argv.includes('--force') || process.argv.includes('--reset') })
    .then(() => {
      console.log(`\nSeed complete in ${((Date.now() - t0) / 1000).toFixed(1)}s. Demo password for every account: ${DEMO_PASSWORD}`);
      console.log('  Platform admin   admin@ethersoftex.org');
      console.log('  School admin     admin@kvp.school        (also principal@, accounts@, teacher@kvp.school)');
      console.log('  Bus driver       driver@kvp.school');
      console.log('  Parent           9876500001  (OTP or password; has children in two schools)');
    })
    .catch((err) => { console.error(err.message ?? err); process.exit(1); });
}
