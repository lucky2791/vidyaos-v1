import type { Tx } from '../../core/db.js';
import { SYSTEM_ROLES } from '../../core/permissions.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';
import { orm } from '../../core/orm.js';
import { academicYears, roles, schools, settings, users } from '../../db/schema.js';

export interface ProvisionInput {
  code: string;
  name: string;
  board?: string;
  city?: string;
  state?: string;
  address?: string;
  phone?: string;
  email?: string;
  plan?: string;
  /** `passwordHash` is used when the password was already hashed (website signup). */
  admin: { name: string; email: string; phone?: string; password?: string; passwordHash?: string };
  academicYear: { name: string; startsOn: string; endsOn: string };
  /** How parents will pay fees, as chosen at onboarding. */
  feeCollection?: FeeCollection;
}

/** Online into the school's own Razorpay account, only at the fee counter, or not decided yet. */
export const FEE_COLLECTION = ['razorpay', 'counter', 'later'] as const;
export type FeeCollection = (typeof FEE_COLLECTION)[number];

/**
 * Creates a ready-to-use school: tenant row, system roles, first academic year,
 * and the school admin account. Runs in a platform (system) transaction.
 */
export async function provisionSchool(tx: Tx, input: ProvisionInput) {
  const q = orm(tx);
  const [created] = await q.insert(schools).values({
    code: input.code.toUpperCase(), name: input.name, board: input.board ?? 'CBSE', city: input.city ?? null, state: input.state ?? null,
    address: input.address ?? null, phone: input.phone ?? null, email: input.email ?? null, plan: input.plan ?? 'standard',
  }).returning({ id: schools.id });
  const school = created!;

  const roleIds: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const [row] = await q.insert(roles).values({ schoolId: school.id, key: r.key, name: r.name, description: r.description, permissions: [...r.permissions], isSystem: true })
      .returning({ id: roles.id });
    roleIds[r.key] = row!.id;
  }

  await q.insert(academicYears).values({ schoolId: school.id, name: input.academicYear.name, startsOn: input.academicYear.startsOn, endsOn: input.academicYear.endsOn, isCurrent: true });

  // Only the two settings that follow from the answer; the school can change both later.
  if (input.feeCollection === 'razorpay') {
    await q.insert(settings).values({ schoolId: school.id, key: 'payments.gateway', value: 'razorpay' });
  } else if (input.feeCollection === 'counter') {
    await q.insert(settings).values({ schoolId: school.id, key: 'payments.online_enabled', value: false });
  }

  const [admin] = await q.insert(users).values({
    schoolId: school.id, roleId: roleIds.school_admin, name: input.admin.name, email: input.admin.email.toLowerCase(),
    phone: input.admin.phone ? normalizePhone(input.admin.phone) : null,
    passwordHash: input.admin.passwordHash ?? await hashPassword(input.admin.password!), designation: 'Administrator',
  }).returning({ id: users.id });

  return { schoolId: school.id, adminUserId: admin!.id, roleIds };
}
