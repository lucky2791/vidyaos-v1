/**
 * Permission catalogue. Roles are stored per school as a list of these keys, so a
 * school can create its own roles from the Roles screen. System roles below are
 * created for every new school and can be edited but not deleted.
 */
export const PERMISSIONS = {
  'dashboard.read': 'View dashboard',
  'settings.read': 'View settings',
  'settings.write': 'Change settings',
  'users.read': 'View staff and users',
  'users.write': 'Add and edit staff and users',
  'roles.write': 'Create and edit roles',
  'academics.read': 'View classes and sections',
  'academics.write': 'Manage classes, sections and holidays',
  'students.read': 'View students',
  'students.write': 'Add, edit and import students',
  'students.export': 'Export student data',
  'attendance.read': 'View attendance',
  'attendance.mark': 'Mark attendance for own sections',
  'attendance.mark_any': 'Mark or edit attendance for any section, any day',
  'fees.read': 'View fees, invoices and payments',
  'fees.write': 'Manage fee heads, structures and invoices',
  'fees.collect': 'Record offline payments (cash, cheque, transfer)',
  'timetable.manage': 'Edit school periods and timetables',
  'homework.write': 'Give homework',
  'leave.decide': 'Approve or reject student leave',
  'exams.manage': 'Create exams, set grading and publish results',
  'marks.enter': 'Enter exam marks',
  'messages.use': 'Exchange messages with parents',
  'pickup.verify': 'Check pickup passes and hand over children',
  'hr.manage': 'Mark staff attendance and approve staff leave',
  'sports.manage': 'Award house points, run clubs and fixtures',
  'canteen.manage': 'Manage the canteen menu, stock and sales',
  'office.manage': 'Front office: call log, lost and found',
  'pettycash.manage': 'Petty cash entries and balance',
  'store.manage': 'Store: issue stock, goods receipt, purchase requests, assets',
  'security.patrol': 'Scan patrol checkpoints and raise notes',
  'hostel.manage': 'Hostel rooms, mess and visitors',
  'health.manage': 'Health camps and screening',
  'observation.manage': 'Class observations of teachers',
  'counsellor.manage': 'Counsellor: private cases, notes and appointments (not in the default admin role)',
  'leader.read': 'Leadership views: compliance, sentiment, board pack',
  'compliance.manage': 'Add and tick off compliance items',
  'library.manage': 'Issue and return library books, collect fines',
  'transport.manage': 'Manage bus routes and riders, see running buses',
  'transport.drive': 'Run bus trips and mark who got on and off',
  'circulars.read': 'Read circulars',
  'circulars.write': 'Publish circulars',
  'reports.read': 'View and export reports',
  'audit.read': 'View audit log',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
/** Counselling is private: the default admin role does not read it. A school gives it to a counsellor on purpose. */
export const PRIVATE_PERMISSIONS: Permission[] = ['counsellor.manage'];

export interface SystemRole {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
}

export const SYSTEM_ROLES: SystemRole[] = [
  {
    key: 'school_admin',
    name: 'School Admin',
    description: 'Full access to this school.',
    permissions: ALL_PERMISSIONS.filter((p) => !PRIVATE_PERMISSIONS.includes(p)),
  },
  {
    key: 'principal',
    name: 'Principal',
    description: 'Sees everything, publishes circulars, edits attendance.',
    permissions: [
      'dashboard.read', 'settings.read', 'users.read', 'academics.read', 'students.read', 'students.export',
      'attendance.read', 'attendance.mark', 'attendance.mark_any', 'fees.read', 'circulars.read',
      'timetable.manage', 'homework.write', 'leave.decide', 'exams.manage', 'marks.enter', 'messages.use', 'hr.manage', 'pickup.verify', 'transport.manage', 'library.manage', 'sports.manage', 'canteen.manage', 'office.manage', 'pettycash.manage', 'store.manage', 'security.patrol', 'hostel.manage', 'health.manage', 'leader.read', 'compliance.manage', 'observation.manage',
      'circulars.write', 'reports.read', 'audit.read',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Fees, invoices, payments and collection reports.',
    permissions: [
      'dashboard.read', 'academics.read', 'students.read', 'students.export', 'fees.read', 'fees.write',
      'fees.collect', 'circulars.read', 'reports.read',
    ],
  },
  {
    key: 'teacher',
    name: 'Teacher',
    description: 'Marks attendance, gives homework and reads circulars.',
    permissions: ['dashboard.read', 'academics.read', 'students.read', 'attendance.read', 'attendance.mark', 'circulars.read', 'homework.write', 'leave.decide', 'marks.enter', 'messages.use', 'pickup.verify', 'sports.manage'],
  },
  {
    key: 'counsellor',
    name: 'Counsellor',
    description: 'Private counselling cases, notes and appointments.',
    permissions: ['dashboard.read', 'academics.read', 'students.read', 'counsellor.manage'],
  },
  {
    key: 'driver',
    name: 'Driver',
    description: 'Runs bus trips and marks who got on and off.',
    permissions: ['transport.drive', 'circulars.read'],
  },
  {
    key: 'parent',
    name: 'Parent',
    description: 'Sees own children only: attendance, fees, circulars.',
    permissions: ['circulars.read'],
  },
];

/** Role keys whose users are parents: they only ever see their own children. */
export const PARENT_ROLE = 'parent';
