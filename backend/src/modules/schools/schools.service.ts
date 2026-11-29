import type { Tx } from '../../core/db.js';
import { SYSTEM_ROLES } from '../../core/permissions.js';
import { hashPassword, normalizePhone } from '../auth/auth.service.js';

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
  const [school] = await tx<{ id: string }[]>`
    insert into schools (code, name, board, city, state, address, phone, email, plan)
    values (${input.code.toUpperCase()}, ${input.name}, ${input.board ?? 'CBSE'}, ${input.city ?? null}, ${input.state ?? null},
            ${input.address ?? null}, ${input.phone ?? null}, ${input.email ?? null}, ${input.plan ?? 'standard'})
    returning id`;

  const roleIds: Record<string, string> = {};
  for (const r of SYSTEM_ROLES) {
    const [row] = await tx<{ id: string }[]>`
      insert into roles (school_id, key, name, description, permissions, is_system)
      values (${school.id}, ${r.key}, ${r.name}, ${r.description}, ${r.permissions}, true) returning id`;
    roleIds[r.key] = row.id;
  }

  await tx`insert into academic_years (school_id, name, starts_on, ends_on, is_current)
           values (${school.id}, ${input.academicYear.name}, ${input.academicYear.startsOn}, ${input.academicYear.endsOn}, true)`;

  // Only the two settings that follow from the answer; the school can change both later.
  if (input.feeCollection === 'razorpay') {
    await tx`insert into settings (school_id, key, value) values (${school.id}, 'payments.gateway', ${tx.json('razorpay')})`;
  } else if (input.feeCollection === 'counter') {
    await tx`insert into settings (school_id, key, value) values (${school.id}, 'payments.online_enabled', ${tx.json(false)})`;
  }

  const [admin] = await tx<{ id: string }[]>`
    insert into users (school_id, role_id, name, email, phone, password_hash, designation)
    values (${school.id}, ${roleIds.school_admin}, ${input.admin.name}, ${input.admin.email.toLowerCase()},
            ${input.admin.phone ? normalizePhone(input.admin.phone) : null}, ${input.admin.passwordHash ?? await hashPassword(input.admin.password!)}, 'Administrator')
    returning id`;

  return { schoolId: school.id, adminUserId: admin.id, roleIds };
}
