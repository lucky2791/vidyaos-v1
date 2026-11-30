// Generated from the database by `npm run db:schema`. Do not edit by hand.
import { sql } from 'drizzle-orm';
import { bigint, boolean, date, doublePrecision, integer, pgTable, real, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';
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

export const aiUsage = pgTable('ai_usage', {
  schoolId: uuid('school_id').notNull(),
  month: text().notNull(),
  requests: integer().notNull().default(sql``),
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

export const classes = pgTable('classes', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  name: text().notNull(),
  grade: integer().notNull(),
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

export const examMarks = pgTable('exam_marks', {
  paperId: uuid('paper_id').notNull(),
  studentId: uuid('student_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  marks: numeric(),
  absent: boolean().notNull().default(sql``),
  enteredBy: uuid('entered_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const examPapers = pgTable('exam_papers', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  examId: uuid('exam_id').notNull(),
  classId: uuid('class_id').notNull(),
  subject: text().notNull(),
  maxMarks: integer('max_marks').notNull(),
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

export const gradingSchemes = pgTable('grading_schemes', {
  schoolId: uuid('school_id').notNull(),
  mode: text().notNull(),
  bands: jsonb().notNull().default(sql``),
  passPercent: integer('pass_percent').notNull().default(sql``),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().default(sql``),
});

export const guardians = pgTable('guardians', {
  id: uuid().notNull().default(sql``),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  userId: uuid('user_id').notNull(),
  relation: text().notNull().default(sql``),
  isPrimary: boolean('is_primary').notNull().default(sql``),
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
});
