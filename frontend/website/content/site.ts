/**
 * ALL the words of the website. Edit this file to change text, features, FAQ,
 * contact details. Prices and plans are NOT here: they come from the platform
 * admin's "Plans & sales" screen, so the website and checkout never disagree.
 */
export const company = {
  product: 'VidyaOS',
  productLong: 'VidyaOS — Smart School Management System',
  name: 'Ethersoftex Pvt Ltd',
  cin: 'U74120UP2015PTC068344',
  since: 2015,
  tagline: 'Run your whole school from one app — on the laptop and on every phone.',
  summary: 'VidyaOS is school management software from Ethersoftex Pvt Ltd for schools in India. It covers attendance, fees with online payment, circulars, a parent and teacher app, and reports, as an installable web app for Android, iPhone and desktop.',
  phone: '+91 91707 04141',
  phoneRaw: '+919170704141',
  whatsappText: 'Hello, I would like a free demo of VidyaOS for my school.',
  website: 'https://ethersoftex.org',
  offices: [
    { city: 'Varanasi', area: 'Varanasi', region: 'Uttar Pradesh', mapQuery: 'Ethersoftex Varanasi' },
    { city: 'Lucknow', area: 'Deva Road, Lucknow', region: 'Uttar Pradesh', mapQuery: 'Deva Road Lucknow' },
  ],
  lastUpdated: '2026-11-30',
};

export const whatsappLink = (text = company.whatsappText) => `https://wa.me/${company.phoneRaw.replace('+', '')}?text=${encodeURIComponent(text)}`;

export const nav = [
  { href: '/features', label: 'Features' },
  { href: '/apps', label: 'Apps' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/security', label: 'Security' },
  { href: '/resources', label: 'Resources' },
  { href: '/about', label: 'About' },
];

export const hero = {
  title: company.tagline,
  sub: 'Attendance, fees, circulars and dashboards for schools, teachers and parents — installable app for Android, iPhone and desktop, works offline.',
};

export const trust = ['Made in India · Varanasi & Lucknow', 'Multi-school SaaS', 'Works offline', 'Data isolated per school', 'UPI / cards via Razorpay or Cashfree'];

export const keyFacts: [string, string][] = [
  ['Product', company.productLong],
  ['Company', `${company.name}, since ${company.since}`],
  ['For', 'Schools in India'],
  ['Platforms', 'Android, iPhone/iPad and desktop (installable web app)'],
  ['Offline', 'Attendance can be marked without internet and syncs later'],
  ['Payments', 'UPI, cards and net banking through the school’s own Razorpay or Cashfree account'],
  ['Contact', `Phone / WhatsApp ${company.phone}`],
];

export const problems = [
  { from: 'Paper attendance registers', to: 'Marked on a phone in seconds; parents of absent children are told at once.' },
  { from: 'Handwritten fee receipts and late-fee sums', to: 'Invoices, online payment, PDF receipts and late fees worked out for you.' },
  { from: 'Notices lost in WhatsApp groups', to: 'Circulars to the right classes, with push notification and read receipts.' },
];

export const highlights = [
  { icon: 'CalendarCheck', title: 'Attendance in 30 seconds', text: 'A class roster with “mark all present”, even without internet.' },
  { icon: 'IndianRupee', title: 'Fees and online payment', text: 'Fee structure, invoices, counter and UPI payments, receipts.' },
  { icon: 'Megaphone', title: 'Circulars with read receipts', text: 'See who received and who read each notice.' },
  { icon: 'Smartphone', title: 'Parent app', text: 'Attendance, fees, circulars and more on the parent’s phone.' },
  { icon: 'BarChart3', title: 'Live dashboards and reports', text: 'Today’s attendance, collections and defaulters, all exportable.' },
  { icon: 'Settings2', title: 'Rules your school controls', text: 'Late fee, grace days, colours and more, without a developer.' },
];

export interface Feature { title: string; text: string; status: 'available' | 'coming_soon' }
export interface FeatureGroup { group: string; icon: string; items: Feature[] }
const on = (title: string, text: string): Feature => ({ title, text, status: 'available' });
const soon = (title: string, text: string): Feature => ({ title, text, status: 'coming_soon' });

export const featureGroups: FeatureGroup[] = [
  { group: 'Sign-in', icon: 'KeyRound', items: [
    on('Staff sign-in', 'Email and password.'), on('Parent sign-in with OTP', 'Mobile number and one-time code.'),
    on('One person, two schools', 'Choose the school after signing in.'), on('Forgot password', 'Reset with a code sent to the mobile on the account.'),
    on('Two-step sign-in', 'Staff can also require a code from an authenticator app.'), on('Secure sessions', 'A stolen session is detected and signed out.'),
  ] },
  { group: 'Students', icon: 'GraduationCap', items: [
    on('Admission and guardians', 'Admission form with parent details.'), on('Fast search and filters', 'By name, admission number or parent phone.'),
    on('Import from Excel/CSV', 'Every row is checked before anything is saved.'), on('Export', 'To Excel, CSV or PDF.'), on('Student profile', 'Attendance calendar and fee history.'),
    on('Class promotion', 'A section moves up at year end; some can be held back, and it can be undone.'),
    on('Certificates and cards', 'Transfer, bonafide and character certificates, identity cards and admit cards.'),
  ] },
  { group: 'Attendance', icon: 'CalendarCheck', items: [
    on('Class-teacher roster', 'Present, Absent, Late, Half-day and “mark all present”.'), on('Works offline', 'Syncs by itself when internet returns.'),
    on('Instant absence alert', 'Parents are notified in the app; by SMS too once your SMS templates are approved.'), on('Holidays and edit rules', 'You decide how long a day can be changed.'), on('Low-attendance alerts', 'See who needs follow-up.'),
  ] },
  { group: 'Fees and payments', icon: 'IndianRupee', items: [
    on('Fee heads and structure', 'Monthly, quarterly, annual and one-time, class-wise.'), on('Invoices', 'Generated for a period.'),
    on('Counter payments', 'Cash, UPI, card, cheque, bank transfer; part payments and concessions.'), on('Overdue and late fee', 'Applied automatically.'),
    on('PDF receipts and invoices', 'With the amount in words.'), on('Reminders', 'Before the due date.'), on('Online payment', 'Parents pay by UPI, cards or net banking into your school’s own Razorpay or Cashfree account.'),
    on('Fees for single students', 'Bus or hostel fee, standing concessions, extra bills and old dues.'),
    on('Family collection', 'Several bills of brothers and sisters on one receipt.'),
  ] },
  { group: 'Accounts', icon: 'IndianRupee', items: [
    on('Day book and registers', 'Money in and out, dues by age, concessions, reversals and fee statements.'),
    on('Income and expenses', 'Salaries, bills and other money, with an export for your accountant.'),
    on('Owner controls', 'Optional approval for concessions and refunds, and a daily cash closing.'),
  ] },
  { group: 'Communication', icon: 'Megaphone', items: [
    on('Circulars', 'To everyone, parents, staff or selected classes, with priority.'), on('Read receipts', 'Reach of every circular.'),
    on('Notifications', 'In-app inbox and push on phone and desktop.'), on('Parent–teacher chat', 'Messages with the class teacher.'), on('Class notices', 'A class teacher writes to the parents of their section.'),
  ] },
  { group: 'Academics', icon: 'BookOpen', items: [
    on('Timetable', 'Class-wise week and each teacher’s week.'), on('Homework', 'Given by teachers, seen by parents.'),
    on('Exams and report cards', 'Marks entry, CBSE or your own grading, printable report cards.'), on('Leave requests', 'Parents apply; teachers approve.'),
    on('Substitute teachers', 'Cover an absent teacher’s periods.'),
  ] },
  { group: 'Transport and safety', icon: 'Bus', items: [
    on('Bus tracking', 'Parents follow the bus. The driver’s phone must keep the app open with the screen on.'),
    on('Boarding check', 'The driver marks who got on and off.'), on('Pickup pass (QR)', 'Parent names who collects; staff verify the code.'),
  ] },
  { group: 'Management', icon: 'ShieldCheck', items: [
    on('Dashboards and reports', 'Attendance, collections, defaulters.'), on('Roles and permissions', 'Admin, principal, accountant, teacher, parent, driver and custom roles.'),
    on('Staff leave and attendance', 'For school staff.'), on('School settings', 'Late fee, grace days, gateway, brand colour, OTP length.'),
    on('Audit log', 'Every change, and each school’s data kept separate.'), on('Separate account per campus', 'A person in two schools chooses one at sign-in.'),
  ] },
  { group: 'AI (optional)', icon: 'Sparkles', items: [
    on('Circular drafts', 'A draft that staff check before publishing.'), on('Ask Vidya', 'Answers from class-wise totals; no pupil names are sent.'),
  ] },
  { group: 'Coming soon', icon: 'Clock', items: [
    soon('Play Store and App Store apps', 'Today VidyaOS installs from the browser.'), soon('UPI Autopay', 'Automatic fee collection with consent.'),
  ] },
];

export const experiences = [
  { id: 'admin', label: 'Admin console', text: 'The office runs students, fees and reports on a laptop.', image: '/screens/admin-dashboard.png', width: 1440, height: 900, alt: 'VidyaOS admin dashboard with attendance and fee collection' },
  { id: 'teacher', label: 'Teacher app', text: 'Teachers mark attendance and give homework from their phone.', image: '/screens/teacher-app.png', width: 390, height: 844, alt: 'VidyaOS teacher home screen on a phone' },
  { id: 'parent', label: 'Parent app', text: 'Parents see attendance, pay fees and read circulars.', image: '/screens/parent-app.png', width: 390, height: 844, alt: 'VidyaOS parent home screen on a phone' },
];

export const onboarding = [
  { title: 'Free demo', text: 'We show VidyaOS on your phone and laptop, or you register online.' },
  { title: 'Your school is set up', text: 'Classes, fee heads and your own rules.' },
  { title: 'Import students', text: 'From Excel or CSV; every row is checked first.' },
  { title: 'Parents sign in', text: 'With a one-time code on their mobile number.' },
];

export const faq = [
  { q: 'Does VidyaOS work without internet?', a: 'Yes, for the parts that matter in class. The app opens offline with the last data, and attendance marked offline is saved on the device and sent automatically when internet returns. Payments need internet.' },
  { q: 'Can parents pay fees online?', a: 'Yes. Parents can pay by UPI, cards or net banking through Razorpay or Cashfree, and the receipt appears in the app. The money goes to your school’s own account, which you connect in Settings; the Pay button appears once that is done.' },
  { q: 'Is our data safe and private?', a: 'Each school’s data is kept separate at the database level, parents see only their own children, passwords and one-time codes protect sign-in, and every change is recorded in an audit log.' },
  { q: 'Can we import our existing student data?', a: 'Yes, from an Excel or CSV file. VidyaOS checks every row and shows problems before saving anything.' },
  { q: 'Does it work on iPhone?', a: 'Yes. Open it in Safari and choose “Add to Home Screen”. On Android and desktop it can be installed from the browser too.' },
  { q: 'How long does setup take?', a: 'An online registration creates your school in a few minutes. How long the rest takes depends on your data: classes, fees and a clean student file.' },
  { q: 'Can we change late-fee rules ourselves?', a: 'Yes. Late fee and grace days are school settings, changed from the Settings screen without a developer.' },
  { q: 'Do you provide training and support?', a: 'Yes. Support is by phone and WhatsApp, and staff training sessions are part of the plans that list them.' },
];

export const securityPoints = [
  { title: 'Each school is separate', text: 'The database itself enforces that one school can never read another’s records.' },
  { title: 'Encrypted connections', text: 'On a public server the app runs over HTTPS.' },
  { title: 'Protected sign-in', text: 'Passwords are stored only as hashes; parents use one-time codes; repeated attempts are limited and an account is locked for a while after many wrong passwords.' },
  { title: 'Two-step sign-in', text: 'Staff accounts can also require a code from an authenticator app on their phone, and it can be made compulsory for platform administrators.' },
  { title: 'No taking over by a colleague', text: 'A staff member cannot give themselves, or anyone else, more access than they already have.' },
  { title: 'Stolen sessions are cut off', text: 'If an old sign-in token is used again, all sessions of that person end.' },
  { title: 'Audit log', text: 'Who changed what and when. Entries cannot be edited.' },
  { title: 'Parents see only their children', text: 'Every request is checked against the parent’s own children.' },
  { title: 'Keys are encrypted', text: 'API keys saved by the platform are stored encrypted.' },
];
