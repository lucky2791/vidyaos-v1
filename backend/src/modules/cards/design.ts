import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { cardDesigns } from '../../db/schema.js';

/**
 * What a school may choose about its cards. A school picks a layout and what goes on it, and may also drag
 * each part to a place of its own (`layout`, as fractions of the card). Parts never leave the card, so every
 * combination still prints.
 */
const color = z.string().regex(/^$|^#[0-9A-Fa-f]{6}$/); // empty = the school's colour
const label = z.string().trim().max(30);

export const STUDENT_FIELDS = ['class', 'rollNo', 'admissionNo', 'dob', 'blood', 'parent', 'phone', 'address'] as const;
export const STAFF_FIELDS = ['designation', 'role', 'phone', 'email'] as const;
export const TEMPLATES = ['classic', 'stripe', 'portrait', 'plain'] as const;

/** Where a part sits: its top-left corner as a fraction of the card's width and height. */
const spot = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
const spots = <T extends readonly string[]>(names: T) =>
  z.object(Object.fromEntries(names.map((n) => [n, spot.optional()])) as Record<T[number], z.ZodOptional<typeof spot>>).strict().nullable();

/** The parts of an identity card that can be moved. */
export const ID_PARTS = ['logo', 'school', 'photo', 'name', 'facts', 'qr', 'address', 'sign'] as const;
/** The parts of an admit card that can be moved. */
export const ADMIT_PARTS = ['logo', 'title', 'student', 'photo'] as const;

export type Spot = z.infer<typeof spot>;
/** Where each part starts, until the school moves it. */
export const ID_SPOTS: Record<(typeof ID_PARTS)[number], Spot> = {
  logo: { x: 0.03, y: 0.026 }, school: { x: 0.128, y: 0.037 }, photo: { x: 0.038, y: 0.217 }, name: { x: 0.287, y: 0.217 },
  facts: { x: 0.287, y: 0.307 }, qr: { x: 0.038, y: 0.788 }, address: { x: 0.189, y: 0.857 }, sign: { x: 0.66, y: 0.931 },
};
/** Height of the top part of an admit card that parts may use; the subject table starts right below it. */
export const admitZone = (photo: boolean) => (photo ? 124 : 92);
export const ADMIT_SPOTS: Record<(typeof ADMIT_PARTS)[number], Spot> = {
  logo: { x: 0, y: 0 }, title: { x: 0.085, y: 0.006 }, student: { x: 0, y: 0.159 }, photo: { x: 0.893, y: 0.147 },
};

const identity = <T extends readonly [string, ...string[]]>(fields: T) => z.object({
  template: z.enum(TEMPLATES),
  color,
  fields: z.array(z.enum(fields)).max(fields.length),
  photo: z.boolean(),
  logo: z.boolean(),
  qr: z.boolean(),
  signLabel: label,
  layout: spots(ID_PARTS),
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
    layout: spots(ADMIT_PARTS),
  }),
};

export type CardKind = keyof typeof SCHEMAS;
export type Designs = { [K in CardKind]: z.infer<(typeof SCHEMAS)[K]> };
export type IdDesign = Designs['student'] | Designs['staff'];
export type AdmitDesign = Designs['admit'];

export const DEFAULTS: Designs = {
  student: { template: 'classic', color: '', fields: ['class', 'rollNo', 'admissionNo', 'dob', 'blood', 'parent', 'phone', 'address'], photo: true, logo: true, qr: false, signLabel: 'Principal', layout: null },
  staff: { template: 'classic', color: '', fields: ['designation', 'role', 'phone'], photo: true, logo: true, qr: false, signLabel: 'Principal', layout: null },
  admit: { color: '', perPage: 2, photo: true, logo: true, title: 'ADMIT CARD', instructions: [], signLabels: ['Class teacher', 'Principal'], invigilator: true, layout: null },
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
