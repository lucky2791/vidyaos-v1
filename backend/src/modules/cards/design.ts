import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { cardDesigns } from '../../db/schema.js';

/**
 * What a school may choose about its cards. A school picks a layout and what goes on it; it does not
 * place things freely, so every combination still prints correctly.
 */
const color = z.string().regex(/^$|^#[0-9A-Fa-f]{6}$/); // empty = the school's colour
const label = z.string().trim().max(30);

export const STUDENT_FIELDS = ['class', 'rollNo', 'admissionNo', 'dob', 'blood', 'parent', 'phone', 'address'] as const;
export const STAFF_FIELDS = ['designation', 'role', 'phone', 'email'] as const;
export const TEMPLATES = ['classic', 'stripe', 'portrait', 'plain'] as const;

const identity = <T extends readonly [string, ...string[]]>(fields: T) => z.object({
  template: z.enum(TEMPLATES),
  color,
  fields: z.array(z.enum(fields)).max(fields.length),
  photo: z.boolean(),
  logo: z.boolean(),
  qr: z.boolean(),
  signLabel: label,
});

export const SCHEMAS = {
  student: identity(STUDENT_FIELDS),
  staff: identity(STAFF_FIELDS),
  admit: z.object({
    color,
    perPage: z.union([z.literal(1), z.literal(2)]),
    photo: z.boolean(),
    logo: z.boolean(),
    title: z.string().trim().min(1).max(30),
    instructions: z.array(z.string().trim().min(1).max(110)).max(6),
    signLabels: z.array(label.min(1)).max(3),
    invigilator: z.boolean(),
  }),
};

export type CardKind = keyof typeof SCHEMAS;
export type Designs = { [K in CardKind]: z.infer<(typeof SCHEMAS)[K]> };
export type IdDesign = Designs['student'] | Designs['staff'];
export type AdmitDesign = Designs['admit'];

export const DEFAULTS: Designs = {
  student: { template: 'classic', color: '', fields: ['class', 'rollNo', 'admissionNo', 'dob', 'blood', 'parent', 'phone', 'address'], photo: true, logo: true, qr: false, signLabel: 'Principal' },
  staff: { template: 'classic', color: '', fields: ['designation', 'role', 'phone'], photo: true, logo: true, qr: false, signLabel: 'Principal' },
  admit: { color: '', perPage: 2, photo: true, logo: true, title: 'ADMIT CARD', instructions: [], signLabels: ['Class teacher', 'Principal'], invigilator: true },
};

/** The school's saved designs, with the standard one for any kind it has not touched. */
export async function designsOf(tx: Tx, schoolId: string): Promise<Designs> {
  const rows = await orm(tx).select({ kind: cardDesigns.kind, design: cardDesigns.design }).from(cardDesigns).where(eq(cardDesigns.schoolId, schoolId));
  const out = { ...DEFAULTS } as Record<CardKind, unknown>;
  for (const r of rows) {
    const kind = r.kind as CardKind;
    // A design saved by an older version keeps its choices; anything new takes the standard value.
    const parsed = SCHEMAS[kind]?.safeParse({ ...DEFAULTS[kind], ...(r.design as object) });
    if (parsed?.success) out[kind] = parsed.data;
  }
  return out as Designs;
}
