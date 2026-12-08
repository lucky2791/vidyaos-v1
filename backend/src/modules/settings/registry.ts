import { z } from 'zod';

/**
 * Settings registry: the single list of every school-level setting.
 * Each entry has a type (zod schema), a default, and UI metadata. The Settings
 * screen is generated from this list, so adding a setting here is all it takes
 * to make it editable — no UI change, no hardcoded value in business code.
 */
export interface SettingDef<T = unknown> {
  key: string;
  group: 'General' | 'Attendance' | 'Fees' | 'Payments' | 'Notifications' | 'Security';
  label: string;
  help: string;
  schema: z.ZodType<T>;
  default: T;
  input: 'text' | 'number' | 'boolean' | 'select' | 'color' | 'money';
  options?: { value: string; label: string }[];
}

const def = <T>(d: SettingDef<T>) => d;

export const SETTINGS = [
  def({
    key: 'school.timezone', group: 'General', label: 'Time zone', input: 'select',
    help: 'Used for "today", attendance dates and due dates.',
    schema: z.enum(['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kathmandu', 'UTC']), default: 'Asia/Kolkata',
    options: [
      { value: 'Asia/Kolkata', label: 'India (IST)' }, { value: 'Asia/Dubai', label: 'Dubai (GST)' },
      { value: 'Asia/Kathmandu', label: 'Nepal (NPT)' }, { value: 'UTC', label: 'UTC' },
    ],
  }),
  def({
    key: 'branding.primary_color', group: 'General', label: 'Brand colour', input: 'color',
    help: 'Accent colour of the apps for this school.',
    schema: z.string().regex(/^#[0-9A-Fa-f]{6}$/), default: '#2D5BFF',
  }),
  def({
    key: 'attendance.edit_window_days', group: 'Attendance', label: 'Teacher edit window (days)', input: 'number',
    help: 'How many past days a teacher may still change attendance. 0 = today only.',
    schema: z.number().int().min(0).max(30), default: 2,
  }),
  def({
    key: 'attendance.notify_parent_on_absent', group: 'Attendance', label: 'Notify parents on absence', input: 'boolean',
    help: 'Send a push notification to guardians when a child is marked absent.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'attendance.low_threshold_percent', group: 'Attendance', label: 'Low attendance alert (%)', input: 'number',
    help: 'Students below this percentage are flagged in reports and on the dashboard.',
    schema: z.number().int().min(1).max(100), default: 75,
  }),
  def({
    key: 'attendance.count_late_as_present', group: 'Attendance', label: 'Count "late" as present', input: 'boolean',
    help: 'If on, late arrivals count fully towards attendance percentage.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'biometric.late_after', group: 'Attendance', label: 'Machine: students are late after', input: 'text',
    help: '24-hour time such as 08:15. A later first punch marks the student late. Empty = never.',
    schema: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 08:15, or leave empty.'), default: '',
  }),
  def({
    key: 'biometric.staff_late_after', group: 'Attendance', label: 'Machine: staff are late after', input: 'text',
    help: '24-hour time such as 07:45. Empty = never.',
    schema: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 07:45, or leave empty.'), default: '',
  }),
  def({
    key: 'biometric.notify_parent_on_arrival', group: 'Attendance', label: 'Machine: tell parents the child arrived', input: 'boolean',
    help: 'Send a notification on the first punch of the day.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'fees.invoice_prefix', group: 'Fees', label: 'Invoice number prefix', input: 'text',
    help: 'Invoice numbers look like PREFIX-2026-00042.',
    schema: z.string().regex(/^[A-Z0-9]{2,8}$/), default: 'INV',
  }),
  def({
    key: 'fees.receipt_prefix', group: 'Fees', label: 'Receipt number prefix', input: 'text',
    help: 'Receipt numbers look like PREFIX-2026-00042.',
    schema: z.string().regex(/^[A-Z0-9]{2,8}$/), default: 'RCT',
  }),
  def({
    key: 'fees.grace_days', group: 'Fees', label: 'Grace period (days)', input: 'number',
    help: 'Days after the due date before an invoice becomes overdue and late fee applies.',
    schema: z.number().int().min(0).max(60), default: 5,
  }),
  def({
    key: 'fees.late_fee_type', group: 'Fees', label: 'Late fee type', input: 'select',
    help: 'Flat amount or a percentage of the invoice subtotal.',
    schema: z.enum(['none', 'flat', 'percent']), default: 'flat',
    options: [{ value: 'none', label: 'No late fee' }, { value: 'flat', label: 'Flat amount' }, { value: 'percent', label: 'Percent of subtotal' }],
  }),
  def({
    key: 'fees.late_fee_value', group: 'Fees', label: 'Late fee value', input: 'number',
    help: 'Flat: amount in rupees. Percent: percentage (e.g. 2 = 2%).',
    schema: z.number().min(0).max(100000), default: 100,
  }),
  def({
    key: 'fees.allow_partial_payment', group: 'Fees', label: 'Allow part payments', input: 'boolean',
    help: 'Parents may pay less than the full balance online.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'fees.auto_bill_day', group: 'Fees', label: 'Make bills automatically on day', input: 'number',
    help: 'Day of the month (1-28) on which this month\'s bills are made from the fee structure. 0 = you make them yourself. One-time fees are never included.',
    schema: z.number().int().min(0).max(28), default: 0,
  }),
  def({
    key: 'fees.auto_bill_due_days', group: 'Fees', label: 'Automatic bills are due after (days)', input: 'number',
    help: 'Days between an automatic bill and its due date.', schema: z.number().int().min(0).max(60), default: 10,
  }),
  def({
    key: 'fees.concession_approval', group: 'Fees', label: 'Concessions need an administrator', input: 'boolean',
    help: 'A concession asked for by other staff waits until an administrator approves it.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'fees.reversal_approval', group: 'Fees', label: 'Reversals and refunds need an administrator', input: 'boolean',
    help: 'A payment is taken back only after an administrator approves it.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'reports.daily_summary_email', group: 'Notifications', label: 'Email administrators a daily summary', input: 'boolean',
    help: 'Yesterday\'s fees, reversals, expenses and concessions, each morning. Needs email to be set up on the platform.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'messages.subject_teachers', group: 'General', label: 'Subject teachers can message parents', input: 'boolean',
    help: 'Teachers with a period in a section see that section\'s parent conversations, as the class teacher does.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'payments.online_enabled', group: 'Payments', label: 'Online payments', input: 'boolean',
    help: 'Show the Pay button in the parent app.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'payments.gateway', group: 'Payments', label: 'Payment gateway', input: 'select',
    help: 'Razorpay and Cashfree use your school\'s own account: add its keys under Settings → Online payments. "Test gateway" is for demos only.',
    schema: z.enum(['mock', 'razorpay', 'cashfree']), default: 'mock',
    options: [{ value: 'mock', label: 'Test gateway (demo)' }, { value: 'razorpay', label: 'Razorpay' }, { value: 'cashfree', label: 'Cashfree' }],
  }),
  def({
    key: 'notifications.push_enabled', group: 'Notifications', label: 'Push notifications', input: 'boolean',
    help: 'Send web-push notifications to installed apps and browsers.',
    schema: z.boolean(), default: true,
  }),
  def({
    key: 'notifications.fee_reminder_days_before', group: 'Notifications', label: 'Fee reminder (days before due)', input: 'number',
    help: 'Remind guardians this many days before an invoice is due. 0 = off.',
    schema: z.number().int().min(0).max(30), default: 3,
  }),
  def({
    key: 'notifications.sms_absent', group: 'Notifications', label: 'SMS: child marked absent', input: 'boolean',
    help: 'SMS to parents as well as the app alert. SMS is charged per message.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'notifications.sms_fee_due', group: 'Notifications', label: 'SMS: fee reminder', input: 'boolean',
    help: 'Sent with the fee reminder before the due date.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'notifications.sms_fee_received', group: 'Notifications', label: 'SMS: fee received', input: 'boolean',
    help: 'Amount and receipt number, after every payment.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'notifications.sms_welcome', group: 'Notifications', label: 'SMS: new parent login', input: 'boolean',
    help: 'Tells a newly added parent where to sign in. Switch this on before importing students if they should all be told.',
    schema: z.boolean(), default: false,
  }),
  def({
    key: 'notifications.sms_urgent_notice', group: 'Notifications', label: 'SMS: urgent circulars', input: 'boolean',
    help: 'SMS to parents for circulars marked urgent.', schema: z.boolean(), default: false,
  }),
  def({
    key: 'auth.otp_length', group: 'Security', label: 'OTP length', input: 'select',
    help: 'Number of digits in login OTPs sent to parents.',
    schema: z.enum(['4', '6']), default: '6',
    options: [{ value: '4', label: '4 digits' }, { value: '6', label: '6 digits' }],
  }),
  def({
    key: 'auth.session_days', group: 'Security', label: 'Stay signed in (days)', input: 'number',
    help: 'How long a device stays signed in without a new login.',
    schema: z.number().int().min(1).max(90), default: 30,
  }),
] as const;

export type SettingKey = (typeof SETTINGS)[number]['key'];
type DefOf<K extends SettingKey> = Extract<(typeof SETTINGS)[number], { key: K }>;
export type SettingValue<K extends SettingKey> = DefOf<K>['default'] extends infer D
  ? D extends string ? string : D extends number ? number : D extends boolean ? boolean : D
  : never;

export const SETTINGS_BY_KEY = new Map<string, SettingDef>(SETTINGS.map((s) => [s.key, s as SettingDef]));
