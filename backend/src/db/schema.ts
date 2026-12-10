// Generated from the database by `npm run db:schema`. Do not edit by hand.
import { sql } from 'drizzle-orm';
import { bigint, boolean, date, doublePrecision, integer, pgTable, real, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
import { bytea, jsonb, numeric } from './types.js';

export const academicYears = pgTable('academic_years', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  startsOn: date('starts_on', { mode: 'string' }).notNull(),
  endsOn: date('ends_on', { mode: 'string' }).notNull(),
  isCurrent: boolean('is_current').notNull().default(sql``),
});

export const accountEntries = pgTable('account_entries', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  kind: text().notNull(),
  voucherNo: text('voucher_no').notNull(),
  entryDate: date('entry_date', { mode: 'string' }).notNull(),
  category: text().notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  method: text().notNull(),
  party: text().notNull().default(sql``),
  reference: text(),
  note: text(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelledBy: uuid('cancelled_by'),
  cancelReason: text('cancel_reason'),
});

export const achievements = pgTable('achievements', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  title: text().notNull(),
  level: text().notNull().default(sql``),
  position: text().notNull().default(sql``),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  recordedBy: uuid('recorded_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const aiUsage = pgTable('ai_usage', {
  schoolId: uuid('school_id').notNull(),
  month: text().notNull(),
  requests: integer().notNull().default(sql``),
});

export const appraisals = pgTable('appraisals', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  period: text().notNull(),
  goals: jsonb().notNull().default(sql``),
  selfRating: numeric('self_rating'),
  teacherComment: text('teacher_comment'),
  status: text().notNull().default(sql``),
  reviewerId: uuid('reviewer_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const approvalRequests = pgTable('approval_requests', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  kind: text().notNull(),
  targetId: uuid('target_id').notNull(),
  payload: jsonb().notNull(),
  summary: text().notNull(),
  status: text().notNull().default(sql``),
  requestedBy: uuid('requested_by'),
  decidedBy: uuid('decided_by'),
  note: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
});

export const assetEvents = pgTable('asset_events', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  note: text().notNull(),
  costPaise: bigint('cost_paise', { mode: 'number' }).notNull().default(sql``),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by'),
});

export const assets = pgTable('assets', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  tag: text().notNull(),
  name: text().notNull(),
  location: text().notNull().default(sql``),
  costPaise: bigint('cost_paise', { mode: 'number' }).notNull(),
  purchasedOn: date('purchased_on', { mode: 'string' }).notNull(),
  warrantyUntil: date('warranty_until', { mode: 'string' }),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const attendance = pgTable('attendance', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  date: date({ mode: 'string' }).notNull(),
  status: text().notNull(),
  remark: text(),
  markedBy: uuid('marked_by'),
  markedAt: timestamp('marked_at', { withTimezone: true }).notNull().default(sql``),
  clientOpId: text('client_op_id'),
});

export const auditLog = pgTable('audit_log', {
  id: bigint({ mode: 'number' }).notNull().default(sql``),
  schoolId: uuid('school_id'),
  userId: uuid('user_id'),
  action: text().notNull(),
  entity: text().notNull(),
  entityId: text('entity_id'),
  meta: jsonb().notNull().default(sql``),
  ip: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const biometricDevices = pgTable('biometric_devices', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  serial: text().notNull(),
  name: text().notNull(),
  active: boolean().notNull().default(sql``),
  lockedIp: text('locked_ip'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastSeenIp: text('last_seen_ip'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const biometricIds = pgTable('biometric_ids', {
  schoolId: uuid('school_id').notNull(),
  pin: text().notNull(),
  studentId: uuid('student_id'),
  userId: uuid('user_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const biometricPunches = pgTable('biometric_punches', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  deviceId: uuid('device_id').notNull(),
  pin: text().notNull(),
  punchedAt: timestamp('punched_at', { withTimezone: true }).notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  atTime: text('at_time').notNull(),
  result: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const busBoardings = pgTable('bus_boardings', {
  tripId: uuid('trip_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  status: text().notNull(),
  markedAt: timestamp('marked_at', { withTimezone: true }).notNull().default(sql``),
});

export const busRiders = pgTable('bus_riders', {
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  routeId: uuid('route_id').notNull(),
  stopId: uuid('stop_id'),
});

export const busRoutes = pgTable('bus_routes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  vehicleNo: text('vehicle_no').notNull(),
  driverId: uuid('driver_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const busStops = pgTable('bus_stops', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  routeId: uuid('route_id').notNull(),
  name: text().notNull(),
  seq: integer().notNull(),
});

export const busTrips = pgTable('bus_trips', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  routeId: uuid('route_id').notNull(),
  driverId: uuid('driver_id'),
  direction: text().notNull(),
  tripDate: date('trip_date', { mode: 'string' }).notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().default(sql``),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  lat: doublePrecision(),
  lng: doublePrecision(),
  accuracyM: real('accuracy_m'),
  locatedAt: timestamp('located_at', { withTimezone: true }),
});

export const callLogs = pgTable('call_logs', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  caller: text().notNull(),
  phone: text().notNull().default(sql``),
  purpose: text().notNull(),
  status: text().notNull().default(sql``),
  note: text().notNull().default(sql``),
  loggedBy: uuid('logged_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const canteenItems = pgTable('canteen_items', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  category: text().notNull().default(sql``),
  pricePaise: bigint('price_paise', { mode: 'number' }).notNull(),
  allergen: text().notNull().default(sql``),
  stock: integer().notNull().default(sql``),
  available: boolean().notNull().default(sql``),
  healthy: boolean().notNull().default(sql``),
});

export const canteenPreorders = pgTable('canteen_preorders', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  itemId: uuid('item_id').notNull(),
  qty: integer().notNull(),
  forDate: date('for_date', { mode: 'string' }).notNull(),
  status: text().notNull().default(sql``),
  note: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const canteenSales = pgTable('canteen_sales', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  itemId: uuid('item_id').notNull(),
  qty: integer().notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  method: text().notNull(),
  soldOn: date('sold_on', { mode: 'string' }).notNull(),
  soldBy: uuid('sold_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const cardDesigns = pgTable('card_designs', {
  schoolId: uuid('school_id').notNull(),
  kind: text().notNull(),
  design: jsonb().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const careerResults = pgTable('career_results', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  scores: jsonb().notNull(),
  top: text().array().notNull(),
  takenBy: uuid('taken_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const cashClosings = pgTable('cash_closings', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  closingDate: date('closing_date', { mode: 'string' }).notNull(),
  userId: uuid('user_id').notNull(),
  expectedPaise: bigint('expected_paise', { mode: 'number' }).notNull(),
  countedPaise: bigint('counted_paise', { mode: 'number' }).notNull(),
  note: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const certificates = pgTable('certificates', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  kind: text().notNull(),
  number: text().notNull(),
  issuedOn: date('issued_on', { mode: 'string' }).notNull(),
  data: jsonb().notNull(),
  issuedBy: uuid('issued_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const circularReads = pgTable('circular_reads', {
  circularId: uuid('circular_id').notNull(),
  userId: uuid('user_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  readAt: timestamp('read_at', { withTimezone: true }).notNull().default(sql``),
});

export const circulars = pgTable('circulars', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  title: text().notNull(),
  body: text().notNull(),
  audience: text().notNull().default(sql``),
  classIds: uuid('class_ids').array().notNull().default(sql``),
  priority: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  sectionIds: uuid('section_ids').array().notNull().default(sql``),
});

export const classSubjects = pgTable('class_subjects', {
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  subjectId: uuid('subject_id').notNull(),
});

export const classes = pgTable('classes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  grade: integer().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const clubAttendance = pgTable('club_attendance', {
  clubId: uuid('club_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  status: text().notNull(),
});

export const clubMembers = pgTable('club_members', {
  clubId: uuid('club_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
});

export const clubs = pgTable('clubs', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  coachId: uuid('coach_id'),
  venue: text().notNull().default(sql``),
  schedule: text().notNull().default(sql``),
});

export const complianceItems = pgTable('compliance_items', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  title: text().notNull(),
  category: text().notNull(),
  dueOn: date('due_on', { mode: 'string' }).notNull(),
  doneOn: date('done_on', { mode: 'string' }),
  owner: text().notNull().default(sql``),
  note: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const counsellorAppointments = pgTable('counsellor_appointments', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  counsellorId: uuid('counsellor_id'),
  requestId: uuid('request_id'),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  atTime: text('at_time').notNull(),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const counsellorCases = pgTable('counsellor_cases', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  code: text().notNull(),
  status: text().notNull().default(sql``),
  followUpOn: date('follow_up_on', { mode: 'string' }),
  openedBy: uuid('opened_by'),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().default(sql``),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

export const counsellorNotes = pgTable('counsellor_notes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  caseId: uuid('case_id').notNull(),
  sessionOn: date('session_on', { mode: 'string' }).notNull(),
  bodyEnc: text('body_enc').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const counsellorRequests = pgTable('counsellor_requests', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  requestedBy: uuid('requested_by'),
  noteEnc: text('note_enc'),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const counters = pgTable('counters', {
  schoolId: uuid('school_id').notNull(),
  key: text().notNull(),
  value: bigint({ mode: 'number' }).notNull().default(sql``),
});

export const demoLeads = pgTable('demo_leads', {
  id: uuid().notNull().default(sql``),
  name: text().notNull(),
  role: text().notNull(),
  school: text().notNull(),
  city: text().notNull(),
  students: text().notNull().default(sql``),
  phone: text().notNull(),
  email: text().notNull().default(sql``),
  callTime: text('call_time').notNull().default(sql``),
  message: text().notNull().default(sql``),
  utmSource: text('utm_source').notNull().default(sql``),
  utmMedium: text('utm_medium').notNull().default(sql``),
  utmCampaign: text('utm_campaign').notNull().default(sql``),
  landingPage: text('landing_page').notNull().default(sql``),
  referrer: text().notNull().default(sql``),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const doubts = pgTable('doubts', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  askedBy: uuid('asked_by'),
  subject: text().notNull(),
  question: text().notNull(),
  status: text().notNull().default(sql``),
  answer: text(),
  answeredBy: uuid('answered_by'),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const ebooks = pgTable('ebooks', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id'),
  subject: text().notNull().default(sql``),
  title: text().notNull(),
  url: text().notNull(),
  addedBy: uuid('added_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const examIncidents = pgTable('exam_incidents', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  examName: text('exam_name').notNull(),
  kind: text().notNull(),
  statement: text().notNull(),
  witness: text().notNull().default(sql``),
  status: text().notNull().default(sql``),
  decision: text(),
  reportedBy: uuid('reported_by'),
  decidedBy: uuid('decided_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const examMarks = pgTable('exam_marks', {
  paperId: uuid('paper_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  marks: numeric(),
  absent: boolean().notNull().default(sql``),
  enteredBy: uuid('entered_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  parts: jsonb(),
});

export const examPapers = pgTable('exam_papers', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  examId: uuid('exam_id').notNull(),
  classId: uuid('class_id').notNull(),
  subject: text().notNull(),
  maxMarks: integer('max_marks').notNull(),
  examDate: date('exam_date', { mode: 'string' }),
  startTime: text('start_time'),
  endTime: text('end_time'),
  parts: jsonb(),
});

export const examRemarks = pgTable('exam_remarks', {
  examId: uuid('exam_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  remark: text().notNull(),
  enteredBy: uuid('entered_by'),
});

export const exams = pgTable('exams', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  academicYearId: uuid('academic_year_id').notNull(),
  name: text().notNull(),
  status: text().notNull().default(sql``),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  grading: jsonb(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const expenseClaims = pgTable('expense_claims', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text().notNull(),
  purpose: text().notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  claimDate: date('claim_date', { mode: 'string' }).notNull(),
  status: text().notNull().default(sql``),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  payslipId: uuid('payslip_id'),
});

export const feeHeads = pgTable('fee_heads', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  code: text().notNull(),
  frequency: text().notNull().default(sql``),
  isActive: boolean('is_active').notNull().default(sql``),
});

export const feeStructures = pgTable('fee_structures', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  academicYearId: uuid('academic_year_id').notNull(),
  classId: uuid('class_id').notNull(),
  feeHeadId: uuid('fee_head_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
});

export const feedbackEntries = pgTable('feedback_entries', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  source: text().notNull(),
  studentId: uuid('student_id'),
  category: text().notNull(),
  rating: smallint().notNull(),
  body: text().notNull().default(sql``),
  sentiment: text().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const fixtures = pgTable('fixtures', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  title: text().notNull(),
  kind: text().notNull().default(sql``),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  venue: text().notNull().default(sql``),
  opponent: text().notNull().default(sql``),
  result: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const flashcardProgress = pgTable('flashcard_progress', {
  studentId: uuid('student_id').notNull(),
  cardId: uuid('card_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  box: smallint().notNull().default(sql``),
  dueOn: date('due_on', { mode: 'string' }).notNull(),
});

export const flashcards = pgTable('flashcards', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  subject: text().notNull(),
  front: text().notNull(),
  back: text().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const foundItems = pgTable('found_items', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  description: text().notNull(),
  place: text().notNull().default(sql``),
  foundOn: date('found_on', { mode: 'string' }).notNull(),
  status: text().notNull().default(sql``),
  claimedBy: text('claimed_by'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const gpsRules = pgTable('gps_rules', {
  schoolId: uuid('school_id').notNull(),
  enabled: boolean().notNull().default(sql``),
  lat: doublePrecision(),
  lng: doublePrecision(),
  radiusM: integer('radius_m').notNull().default(sql``),
  lateAfter: text('late_after').notNull().default(sql``),
  checkOut: boolean('check_out').notNull().default(sql``),
  oneDevice: boolean('one_device').notNull().default(sql``),
});

export const gradingSchemes = pgTable('grading_schemes', {
  schoolId: uuid('school_id').notNull(),
  mode: text().notNull(),
  bands: jsonb().notNull().default(sql``),
  passPercent: integer('pass_percent').notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  groups: jsonb().notNull().default(sql``),
});

export const guardians = pgTable('guardians', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  userId: uuid('user_id').notNull(),
  relation: text().notNull().default(sql``),
  isPrimary: boolean('is_primary').notNull().default(sql``),
});

export const healthCamps = pgTable('health_camps', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  campOn: date('camp_on', { mode: 'string' }).notNull(),
  doctor: text().notNull().default(sql``),
});

export const healthScreenings = pgTable('health_screenings', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  campId: uuid('camp_id').notNull(),
  studentId: uuid('student_id').notNull(),
  heightCm: numeric('height_cm').notNull(),
  weightKg: numeric('weight_kg').notNull(),
  visionL: text('vision_l').notNull().default(sql``),
  visionR: text('vision_r').notNull().default(sql``),
  dental: text().notNull().default(sql``),
  referral: boolean().notNull().default(sql``),
  createdBy: uuid('created_by'),
});

export const holidays = pgTable('holidays', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  date: date({ mode: 'string' }).notNull(),
  name: text().notNull(),
});

export const homework = pgTable('homework', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  subject: text().notNull(),
  title: text().notNull(),
  details: text().notNull().default(sql``),
  dueDate: date('due_date', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  editedAt: timestamp('edited_at', { withTimezone: true }),
});

export const homeworkFiles = pgTable('homework_files', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  homeworkId: uuid('homework_id').notNull(),
  name: text().notNull(),
  mime: text().notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storage: text().notNull().default(sql``),
  objectKey: text('object_key'),
  data: bytea(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const hostelAllocations = pgTable('hostel_allocations', {
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  roomId: uuid('room_id').notNull(),
});

export const hostelApprovedVisitors = pgTable('hostel_approved_visitors', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  name: text().notNull(),
  relation: text().notNull(),
});

export const hostelRooms = pgTable('hostel_rooms', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  beds: integer().notNull(),
});

export const hostelVisits = pgTable('hostel_visits', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  visitorName: text('visitor_name').notNull(),
  relation: text().notNull().default(sql``),
  approved: boolean().notNull(),
  decision: text().notNull().default(sql``),
  inAt: timestamp('in_at', { withTimezone: true }).notNull().default(sql``),
  outAt: timestamp('out_at', { withTimezone: true }),
  loggedBy: uuid('logged_by'),
});

export const houseMembers = pgTable('house_members', {
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  houseId: uuid('house_id').notNull(),
});

export const housePoints = pgTable('house_points', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  houseId: uuid('house_id').notNull(),
  studentId: uuid('student_id'),
  points: integer().notNull(),
  reason: text().notNull(),
  event: text().notNull().default(sql``),
  awardedBy: uuid('awarded_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const houses = pgTable('houses', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  color: text().notNull().default(sql``),
});

export const invoiceLines = pgTable('invoice_lines', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  feeHeadId: uuid('fee_head_id'),
  description: text().notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
});

export const invoices = pgTable('invoices', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  number: text().notNull(),
  periodLabel: text('period_label').notNull(),
  issueDate: date('issue_date', { mode: 'string' }).notNull(),
  dueDate: date('due_date', { mode: 'string' }).notNull(),
  subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
  lateFeePaise: bigint('late_fee_paise', { mode: 'number' }).notNull().default(sql``),
  discountPaise: bigint('discount_paise', { mode: 'number' }).notNull().default(sql``),
  paidPaise: bigint('paid_paise', { mode: 'number' }).notNull().default(sql``),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const leaveRequests = pgTable('leave_requests', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  fromDate: date('from_date', { mode: 'string' }).notNull(),
  toDate: date('to_date', { mode: 'string' }).notNull(),
  reason: text().notNull(),
  status: text().notNull().default(sql``),
  requestedBy: uuid('requested_by'),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const libraryAuditScans = pgTable('library_audit_scans', {
  auditId: uuid('audit_id').notNull(),
  copyId: uuid('copy_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  scannedAt: timestamp('scanned_at', { withTimezone: true }).notNull().default(sql``),
});

export const libraryAudits = pgTable('library_audits', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  status: text().notNull().default(sql``),
  startedOn: date('started_on', { mode: 'string' }).notNull(),
  closedOn: date('closed_on', { mode: 'string' }),
  startedBy: uuid('started_by'),
  missing: integer(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const libraryBooks = pgTable('library_books', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  isbn: text(),
  title: text().notNull(),
  author: text().notNull().default(sql``),
  publisher: text().notNull().default(sql``),
  category: text().notNull().default(sql``),
  shelf: text().notNull().default(sql``),
  pricePaise: bigint('price_paise', { mode: 'number' }).notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const libraryCopies = pgTable('library_copies', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  bookId: uuid('book_id').notNull(),
  accessionNo: text('accession_no').notNull(),
  status: text().notNull().default(sql``),
});

export const libraryLoans = pgTable('library_loans', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  copyId: uuid('copy_id').notNull(),
  studentId: uuid('student_id').notNull(),
  issuedOn: date('issued_on', { mode: 'string' }).notNull(),
  dueOn: date('due_on', { mode: 'string' }).notNull(),
  returnedOn: date('returned_on', { mode: 'string' }),
  renewals: integer().notNull().default(sql``),
  finePaise: bigint('fine_paise', { mode: 'number' }).notNull().default(sql``),
  fineStatus: text('fine_status').notNull().default(sql``),
  issuedBy: uuid('issued_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const lostReports = pgTable('lost_reports', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  description: text().notNull(),
  reporter: text().notNull(),
  phone: text().notNull().default(sql``),
  reportedOn: date('reported_on', { mode: 'string' }).notNull(),
  closed: boolean().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const maintenanceTickets = pgTable('maintenance_tickets', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  title: text().notNull(),
  detail: text().notNull().default(sql``),
  assetId: uuid('asset_id'),
  source: text().notNull().default(sql``),
  status: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const messMenu = pgTable('mess_menu', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  meal: text().notNull(),
  items: text().notNull(),
});

export const messSkips = pgTable('mess_skips', {
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  meal: text().notNull(),
  reason: text().notNull().default(sql``),
});

export const messageReads = pgTable('message_reads', {
  studentId: uuid('student_id').notNull(),
  userId: uuid('user_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull().default(sql``),
});

export const messages = pgTable('messages', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  senderId: uuid('sender_id'),
  fromParent: boolean('from_parent').notNull(),
  body: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const notifications = pgTable('notifications', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text().notNull(),
  title: text().notNull(),
  body: text().notNull(),
  link: text(),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const observations = pgTable('observations', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  teacherId: uuid('teacher_id').notNull(),
  observerId: uuid('observer_id'),
  sectionId: uuid('section_id'),
  subject: text().notNull().default(sql``),
  observedOn: date('observed_on', { mode: 'string' }).notNull(),
  ratings: jsonb().notNull().default(sql``),
  overall: numeric(),
  strengths: text().notNull().default(sql``),
  nextSteps: text('next_steps').notNull().default(sql``),
  status: text().notNull().default(sql``),
  sharedAt: timestamp('shared_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const otpCodes = pgTable('otp_codes', {
  id: uuid().notNull().default(sql``),
  phone: text().notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer().notNull().default(sql``),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const outbox = pgTable('outbox', {
  id: bigint({ mode: 'number' }).notNull().default(sql``),
  schoolId: uuid('school_id'),
  kind: text().notNull(),
  payload: jsonb().notNull().default(sql``),
  status: text().notNull().default(sql``),
  attempts: integer().notNull().default(sql``),
  lastError: text('last_error'),
  runAfter: timestamp('run_after', { withTimezone: true }).notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  doneAt: timestamp('done_at', { withTimezone: true }),
});

export const patrolCheckpoints = pgTable('patrol_checkpoints', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  sort: integer().notNull().default(sql``),
});

export const patrolScans = pgTable('patrol_scans', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  checkpointId: uuid('checkpoint_id').notNull(),
  roundOn: date('round_on', { mode: 'string' }).notNull(),
  roundNo: integer('round_no').notNull(),
  scannedBy: uuid('scanned_by'),
  scannedAt: timestamp('scanned_at', { withTimezone: true }).notNull().default(sql``),
});

export const paymentOrders = pgTable('payment_orders', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  gateway: text().notNull(),
  gatewayOrderId: text('gateway_order_id').notNull(),
  status: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const paymentReversals = pgTable('payment_reversals', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  paymentId: uuid('payment_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  studentId: uuid('student_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  method: text().notNull(),
  gateway: text(),
  gatewayPaymentId: text('gateway_payment_id'),
  reference: text(),
  receiptNo: text('receipt_no').notNull(),
  receivedBy: uuid('received_by'),
  paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
  kind: text().notNull(),
  reason: text().notNull(),
  refundMethod: text('refund_method'),
  refundReference: text('refund_reference'),
  reversedBy: uuid('reversed_by'),
  reversedOn: date('reversed_on', { mode: 'string' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const payments = pgTable('payments', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  studentId: uuid('student_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  method: text().notNull(),
  gateway: text(),
  gatewayPaymentId: text('gateway_payment_id'),
  reference: text(),
  receiptNo: text('receipt_no').notNull(),
  receivedBy: uuid('received_by'),
  paidAt: timestamp('paid_at', { withTimezone: true }).notNull().default(sql``),
  batchId: uuid('batch_id'),
});

export const payrollRules = pgTable('payroll_rules', {
  schoolId: uuid('school_id').notNull(),
  latesPerDay: integer('lates_per_day').notNull().default(sql``),
});

export const payslips = pgTable('payslips', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  month: text().notNull(),
  earnings: jsonb().notNull(),
  deductions: jsonb().notNull(),
  claims: jsonb().notNull().default(sql``),
  counts: jsonb().notNull(),
  grossPaise: bigint('gross_paise', { mode: 'number' }).notNull(),
  lopDays: numeric('lop_days').notNull(),
  lopPaise: bigint('lop_paise', { mode: 'number' }).notNull(),
  adjustmentPaise: bigint('adjustment_paise', { mode: 'number' }).notNull().default(sql``),
  note: text().notNull().default(sql``),
  netPaise: bigint('net_paise', { mode: 'number' }).notNull(),
  finalisedBy: uuid('finalised_by'),
  finalisedAt: timestamp('finalised_at', { withTimezone: true }).notNull().default(sql``),
});

export const personPhotos = pgTable('person_photos', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id'),
  userId: uuid('user_id'),
  mime: text().notNull(),
  storage: text().notNull().default(sql``),
  objectKey: text('object_key'),
  data: bytea(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const pettyCash = pgTable('petty_cash', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  kind: text().notNull(),
  head: text().notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  billRef: text('bill_ref'),
  note: text().notNull().default(sql``),
  entryDate: date('entry_date', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const pickupPasses = pgTable('pickup_passes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  personName: text('person_name').notNull(),
  relation: text().notNull(),
  phone: text(),
  code: text().notNull(),
  validOn: date('valid_on', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by'),
  usedAt: timestamp('used_at', { withTimezone: true }),
  usedBy: uuid('used_by'),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const plans = pgTable('plans', {
  key: text().notNull(),
  name: text().notNull(),
  tagline: text().notNull().default(sql``),
  features: text().array().notNull().default(sql``),
  pricePaise: integer('price_paise').notNull().default(sql``),
  minYearlyPaise: integer('min_yearly_paise').notNull().default(sql``),
  studentLimit: integer('student_limit'),
  trialDays: integer('trial_days').notNull().default(sql``),
  isPublic: boolean('is_public').notNull().default(sql``),
  selfServe: boolean('self_serve').notNull().default(sql``),
  popular: boolean().notNull().default(sql``),
  sort: integer().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  excludedModules: text('excluded_modules').array().notNull().default(sql``),
});

export const platformInvoices = pgTable('platform_invoices', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  number: text().notNull(),
  source: text().notNull(),
  sourceId: uuid('source_id').notNull(),
  issuedOn: date('issued_on', { mode: 'string' }).notNull(),
  data: jsonb().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const platformSettings = pgTable('platform_settings', {
  key: text().notNull(),
  value: text().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const poLines = pgTable('po_lines', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  poId: uuid('po_id').notNull(),
  itemName: text('item_name').notNull(),
  orderedQty: integer('ordered_qty').notNull(),
  receivedQty: integer('received_qty').notNull().default(sql``),
  unitPaise: bigint('unit_paise', { mode: 'number' }).notNull().default(sql``),
});

export const promotionDecisions = pgTable('promotion_decisions', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  academicYearId: uuid('academic_year_id').notNull(),
  decision: text().notNull(),
  remark: text().notNull().default(sql``),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().default(sql``),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  number: text().notNull(),
  vendor: text().notNull(),
  orderedOn: date('ordered_on', { mode: 'string' }).notNull(),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const purchaseRequests = pgTable('purchase_requests', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  itemName: text('item_name').notNull(),
  qty: integer().notNull(),
  estPaise: bigint('est_paise', { mode: 'number' }).notNull(),
  neededBy: date('needed_by', { mode: 'string' }),
  reason: text().notNull().default(sql``),
  status: text().notNull().default(sql``),
  requestedBy: uuid('requested_by'),
  decidedBy: uuid('decided_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  endpoint: text().notNull(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid().notNull().default(sql``),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  replacedBy: uuid('replaced_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const remedialGroups = pgTable('remedial_groups', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  subject: text().notNull(),
  sectionId: uuid('section_id').notNull(),
  threshold: integer().notNull().default(sql``),
  meets: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const remedialMembers = pgTable('remedial_members', {
  groupId: uuid('group_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().default(sql``),
});

export const roles = pgTable('roles', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  key: text().notNull(),
  name: text().notNull(),
  description: text(),
  permissions: text().array().notNull().default(sql``),
  isSystem: boolean('is_system').notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const scholarshipApplications = pgTable('scholarship_applications', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  appliedBy: uuid('applied_by'),
  scheme: text().notNull(),
  reason: text().notNull(),
  status: text().notNull().default(sql``),
  discountPercent: integer('discount_percent'),
  decisionNote: text('decision_note'),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const schoolGateways = pgTable('school_gateways', {
  schoolId: uuid('school_id').notNull(),
  keyId: text('key_id').notNull(),
  keySecret: text('key_secret').notNull(),
  webhookSecret: text('webhook_secret'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  provider: text().notNull().default(sql``),
  mode: text().notNull().default(sql``),
});

export const schoolLogos = pgTable('school_logos', {
  schoolId: uuid('school_id').notNull(),
  mime: text().notNull(),
  data: bytea(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  storage: text().notNull().default(sql``),
  objectKey: text('object_key'),
});

export const schools = pgTable('schools', {
  id: uuid().notNull().default(sql``),
  code: text().notNull(),
  name: text().notNull(),
  board: text().notNull().default(sql``),
  city: text(),
  state: text(),
  address: text(),
  phone: text(),
  email: text(),
  brandColor: text('brand_color').notNull().default(sql``),
  plan: text().notNull().default(sql``),
  status: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  paidUntil: date('paid_until', { mode: 'string' }),
  subdomain: text(),
  disabledModules: text('disabled_modules').array().notNull().default(sql``),
});

export const sections = pgTable('sections', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  classId: uuid('class_id').notNull(),
  name: text().notNull(),
  room: text(),
  classTeacherId: uuid('class_teacher_id'),
  capacity: integer().notNull().default(sql``),
});

export const settings = pgTable('settings', {
  schoolId: uuid('school_id').notNull(),
  key: text().notNull(),
  value: jsonb().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const signupOrders = pgTable('signup_orders', {
  id: uuid().notNull().default(sql``),
  planKey: text('plan_key').notNull(),
  cycle: text().notNull(),
  students: integer().notNull(),
  school: jsonb().notNull(),
  adminName: text('admin_name').notNull(),
  adminEmail: text('admin_email').notNull(),
  adminPhone: text('admin_phone').notNull(),
  passwordHash: text('password_hash').notNull(),
  basePaise: integer('base_paise').notNull(),
  gstPaise: integer('gst_paise').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  gateway: text(),
  gatewayOrderId: text('gateway_order_id'),
  gatewayPaymentId: text('gateway_payment_id'),
  status: text().notNull().default(sql``),
  schoolId: uuid('school_id'),
  utm: jsonb().notNull().default(sql``),
  ip: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  paidAt: timestamp('paid_at', { withTimezone: true }),
});

export const staffAttendance = pgTable('staff_attendance', {
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  date: date({ mode: 'string' }).notNull(),
  status: text().notNull(),
  markedBy: uuid('marked_by'),
  markedAt: timestamp('marked_at', { withTimezone: true }).notNull().default(sql``),
});

export const staffDevices = pgTable('staff_devices', {
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  deviceId: text('device_id').notNull(),
  deviceName: text('device_name').notNull().default(sql``),
  registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().default(sql``),
});

export const staffDocuments = pgTable('staff_documents', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text().notNull(),
  expiresOn: date('expires_on', { mode: 'string' }),
  note: text().notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const staffLeaves = pgTable('staff_leaves', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  kind: text().notNull(),
  fromDate: date('from_date', { mode: 'string' }).notNull(),
  toDate: date('to_date', { mode: 'string' }).notNull(),
  reason: text().notNull(),
  status: text().notNull().default(sql``),
  decidedBy: uuid('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const staffPunches = pgTable('staff_punches', {
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  date: date({ mode: 'string' }).notNull(),
  inAt: timestamp('in_at', { withTimezone: true }).notNull().default(sql``),
  inDistanceM: integer('in_distance_m').notNull(),
  outAt: timestamp('out_at', { withTimezone: true }),
  outDistanceM: integer('out_distance_m'),
});

export const staffSalaries = pgTable('staff_salaries', {
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  earnings: jsonb().notNull(),
  deductions: jsonb().notNull().default(sql``),
  bankAccount: text('bank_account'),
  bankIfsc: text('bank_ifsc'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const storeIssues = pgTable('store_issues', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  itemId: uuid('item_id').notNull(),
  department: text().notNull(),
  qty: integer().notNull(),
  receivedBy: text('received_by').notNull(),
  issuedBy: uuid('issued_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const storeItems = pgTable('store_items', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  unit: text().notNull().default(sql``),
  stock: integer().notNull().default(sql``),
  reorderLevel: integer('reorder_level').notNull().default(sql``),
  hazard: boolean().notNull().default(sql``),
  pricePaise: integer('price_paise'),
  sellable: boolean().notNull().default(sql``),
});

export const storeOrderLines = pgTable('store_order_lines', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  orderId: uuid('order_id').notNull(),
  itemId: uuid('item_id').notNull(),
  qty: integer().notNull(),
  pricePaise: integer('price_paise').notNull(),
});

export const storeOrders = pgTable('store_orders', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  placedBy: uuid('placed_by'),
  status: text().notNull().default(sql``),
  totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  collectedAt: timestamp('collected_at', { withTimezone: true }),
});

export const studentConcessions = pgTable('student_concessions', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  feeHeadId: uuid('fee_head_id'),
  kind: text().notNull(),
  value: integer().notNull(),
  reason: text().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const studentFees = pgTable('student_fees', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  feeHeadId: uuid('fee_head_id').notNull(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
});

export const studentHistory = pgTable('student_history', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  academicYearId: uuid('academic_year_id').notNull(),
  classId: uuid('class_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  rollNo: integer('roll_no'),
  result: text().notNull(),
  batchId: uuid('batch_id').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const studentNotes = pgTable('student_notes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  body: text().notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const students = pgTable('students', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  admissionNo: text('admission_no').notNull(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull().default(sql``),
  gender: text().notNull(),
  dob: date({ mode: 'string' }),
  classId: uuid('class_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  rollNo: integer('roll_no'),
  bloodGroup: text('blood_group'),
  address: text(),
  status: text().notNull().default(sql``),
  admittedOn: date('admitted_on', { mode: 'string' }).notNull().default(sql``),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  category: text(),
  apaarId: text('apaar_id'),
  pen: text(),
  previousSchool: text('previous_school'),
});

export const subjects = pgTable('subjects', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const subscriptionPayments = pgTable('subscription_payments', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  planKey: text('plan_key').notNull(),
  cycle: text().notNull(),
  students: integer().notNull(),
  basePaise: integer('base_paise').notNull(),
  gstPaise: integer('gst_paise').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  gateway: text().notNull(),
  gatewayOrderId: text('gateway_order_id').notNull(),
  gatewayPaymentId: text('gateway_payment_id'),
  status: text().notNull().default(sql``),
  periodFrom: date('period_from', { mode: 'string' }),
  periodTo: date('period_to', { mode: 'string' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  method: text(),
  reference: text(),
  recordedBy: uuid('recorded_by'),
});

export const substitutions = pgTable('substitutions', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  periodId: uuid('period_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  teacherId: uuid('teacher_id').notNull(),
  createdBy: uuid('created_by'),
});

export const surveyResponses = pgTable('survey_responses', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  surveyId: uuid('survey_id').notNull(),
  userId: uuid('user_id').notNull(),
  answers: jsonb().notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().default(sql``),
});

export const surveys = pgTable('surveys', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  title: text().notNull(),
  description: text().notNull().default(sql``),
  questions: jsonb().notNull(),
  closesOn: date('closes_on', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const timetableEntries = pgTable('timetable_entries', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  sectionId: uuid('section_id').notNull(),
  periodId: uuid('period_id').notNull(),
  day: integer().notNull(),
  subject: text().notNull(),
  teacherId: uuid('teacher_id'),
});

export const timetablePeriods = pgTable('timetable_periods', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  number: integer().notNull(),
  label: text().notNull(),
  startsAt: time('starts_at').notNull(),
  endsAt: time('ends_at').notNull(),
  isBreak: boolean('is_break').notNull().default(sql``),
});

export const trainingRecords = pgTable('training_records', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  userId: uuid('user_id').notNull(),
  title: text().notNull(),
  hours: numeric().notNull(),
  status: text().notNull().default(sql``),
  completedOn: date('completed_on', { mode: 'string' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});

export const users = pgTable('users', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id'),
  roleId: uuid('role_id'),
  name: text().notNull(),
  email: text(),
  phone: text(),
  passwordHash: text('password_hash'),
  designation: text(),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(sql``),
  status: text().notNull().default(sql``),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
  totpSecret: text('totp_secret'),
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  totpLastStep: bigint('totp_last_step', { mode: 'number' }),
  platformRole: text('platform_role').notNull().default(sql``),
});

export const vehicleLogs = pgTable('vehicle_logs', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  vehicleNo: text('vehicle_no').notNull(),
  kind: text().notNull(),
  onDate: date('on_date', { mode: 'string' }).notNull(),
  odometerKm: integer('odometer_km').notNull(),
  litres: numeric(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  note: text().notNull().default(sql``),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().default(sql``),
});
