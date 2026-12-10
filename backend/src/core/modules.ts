/** Parts of the product a plan can leave out, and the addresses that belong to each. */
export const MODULES = {
  timetable: 'Timetable',
  homework: 'Homework',
  exams: 'Exams and report cards',
  messages: 'Parent–teacher messages',
  transport: 'School bus tracking',
  pickup: 'Pickup pass',
  hr: 'Staff leave and attendance',
  ai: 'AI features',
  library: 'Library',
  sports: 'Sports and clubs',
  canteen: 'Canteen',
  store: 'School store and maintenance',
  hostel: 'Hostel',
  security: 'Security patrol',
  counsellor: 'Counselling',
  leader: 'Leadership dashboard',
  biometric: 'Card and fingerprint attendance',
} as const;

export type Module = keyof typeof MODULES;
export const MODULE_KEYS = Object.keys(MODULES) as Module[];

const child = '/api/parent/children/[^/]+';
const PATHS: [Module, RegExp][] = [
  ['timetable', new RegExp(`^(/api/timetable|${child}/timetable)(/|$)`)],
  ['homework', new RegExp(`^(/api/homework|${child}/homework)(/|$)`)],
  ['exams', new RegExp(`^(/api/exams|/api/grading|${child}/results)(/|$)`)],
  ['messages', new RegExp(`^(/api/messages|${child}/messages)(/|$)`)],
  ['transport', new RegExp(`^(/api/transport|/api/driver|${child}/bus)(/|$)`)],
  ['pickup', new RegExp(`^(/api/pickup|/api/parent/pickup-passes|${child}/pickup-passes)(/|$)`)],
  ['hr', /^\/api\/(hr|payroll)(\/|$)/],
  ['ai', /^\/api\/ai(\/|$)/],
  ['library', new RegExp(`^(/api/library|${child}/library)(/|$)`)],
  ['sports', new RegExp(`^(/api/sports|${child}/activities)(/|$)`)],
  ['canteen', /^\/api\/canteen(\/|$)/],
  ['store', /^\/api\/(store|parent\/store|parent\/store-orders)(\/|$)/],
  ['hostel', /^\/api\/hostel(\/|$)/],
  ['security', /^\/api\/security(\/|$)/],
  ['counsellor', new RegExp(`^(/api/counsellor|${child}/counsellor)(/|$)`)],
  ['leader', /^\/api\/leader(\/|$)/],
  ['biometric', /^\/api\/biometric(\/|$)/],
];

export const moduleOf = (url: string): Module | null => {
  const path = url.split('?')[0]!;
  return PATHS.find(([, re]) => re.test(path))?.[0] ?? null;
};
