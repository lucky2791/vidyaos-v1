import {
  Bell, BookOpen, Boxes, ScanLine, IdCard, ListChecks, BedDouble, HeartPulse, ShieldAlert, Gauge, HelpCircle, Layers, Trophy, UtensilsCrossed, Fuel, PhoneCall, UserCheck, BookOpenCheck, Building2, CalendarCheck, CalendarClock, NotebookPen, CalendarOff, Award, MessageSquare, Briefcase, QrCode, KeyRound, Bus, Sparkles, Activity, Tags, ClipboardList, FileBarChart, GraduationCap, Home, IndianRupee,
  LayoutDashboard, Megaphone, Settings, ShieldCheck, User, Users, type LucideIcon, Globe, CreditCard, ReceiptText } from 'lucide-react';
import type { useAuth } from '@/lib/auth';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  group?: string;
  badge?: 'notifications' | 'circulars';
}

type Auth = ReturnType<typeof useAuth>;

/** Sidebar / "More" menu items the current user may open. */
/** Menu entries of parts the school's plan leaves out are not shown. */
const MODULE_OF: Record<string, string> = {
  '/timetable': 'timetable', '/homework': 'homework', '/exams': 'exams', '/results': 'exams', '/messages': 'messages',
  '/transport': 'transport', '/bus': 'transport', '/pickup': 'pickup', '/hr': 'hr', '/desk': 'hr', '/payroll': 'hr', '/fuel': 'transport', '/store': 'store', '/leader': 'leader', '/academic': 'exams', '/family': 'comms', '/patrol': 'security', '/hostel': 'hostel', '/camp': 'health', '/incidents': 'exams', '/ask': 'ai',
  '/library': 'library', '/sports': 'sports', '/canteen': 'canteen', '/counsellor': 'counsellor', '/counselling': 'counsellor', '/activities': 'sports', '/biometric': 'biometric',
};
const inPlan = (auth: Auth) => (item: NavItem) => !auth.me?.excludedModules?.includes(MODULE_OF[item.to] ?? '');

/** The platform screens a role may open; the server refuses the rest anyway. */
const PLATFORM_NEEDS: Record<string, string[]> = {
  '/plans': ['billing.view', 'website.view'], '/billing': ['billing.view'], '/revenue': ['billing.view'], '/announcements': ['announce'],
  '/website': ['website.view'], '/admins': ['admins'], '/platform-audit': ['audit'], '/integrations': ['integrations'], '/health': ['health.view'],
};
const platformMenu = (auth: Auth, items: NavItem[]) =>
  items.filter((i) => !PLATFORM_NEEDS[i.to] || auth.can(...PLATFORM_NEEDS[i.to]!.map((a) => `platform.${a}`)));

export function navFor(auth: Auth): NavItem[] {
  return allNav(auth).filter(inPlan(auth));
}

function allNav(auth: Auth): NavItem[] {
  if (auth.isPlatform) {
    return platformMenu(auth, [
      { to: '/home', label: 'Schools', icon: Building2, group: 'Platform' },
      { to: '/overview', label: 'Overview', icon: LayoutDashboard, group: 'Platform' },
      { to: '/plans', label: 'Plans & sales', icon: Tags, group: 'Platform' },
      { to: '/billing', label: 'Usage & billing', icon: IndianRupee, group: 'Platform' },
      { to: '/revenue', label: 'Revenue & GST', icon: ReceiptText, group: 'Platform' },
      { to: '/announcements', label: 'Announcements', icon: Megaphone, group: 'Platform' },
      { to: '/website', label: 'Website', icon: Globe, group: 'Platform' },
      { to: '/admins', label: 'Platform admins', icon: Users, group: 'Control' },
      { to: '/platform-audit', label: 'Audit log', icon: ShieldCheck, group: 'Control' },
      { to: '/integrations', label: 'Integrations', icon: KeyRound, group: 'Control' },
      { to: '/health', label: 'System health', icon: Activity, group: 'Control' },
      { to: '/account', label: 'My account', icon: User, group: 'Account' },
    ]);
  }
  if (auth.isParent) {
    return [
      { to: '/home', label: 'Home', icon: Home },
      { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/fees', label: 'Fees', icon: IndianRupee },
      { to: '/homework', label: 'Homework', icon: NotebookPen },
      { to: '/timetable', label: 'Timetable', icon: CalendarClock },
      { to: '/leaves', label: 'Leave', icon: CalendarOff },
      { to: '/library', label: 'Library', icon: BookOpen },
      { to: '/results', label: 'Results', icon: Award },
      { to: '/questions', label: 'Ask a teacher', icon: HelpCircle },
      { to: '/counselling', label: 'Counsellor', icon: HeartPulse },
      { to: '/practice', label: 'Practice cards', icon: BookOpenCheck },
      { to: '/ebooks', label: 'E-books', icon: BookOpen },
      { to: '/activities', label: 'House & clubs', icon: Trophy },
      { to: '/career', label: 'Career quiz', icon: Sparkles },
      { to: '/surveys', label: 'Surveys', icon: ClipboardList },
      { to: '/scholarship', label: 'Scholarship', icon: Award },
      { to: '/store', label: 'School store', icon: Boxes },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
      { to: '/pickup', label: 'Pickup pass', icon: QrCode },
      { to: '/bus', label: 'School bus', icon: Bus },
      { to: '/circulars', label: 'Circulars', icon: Megaphone, badge: 'circulars' },
      { to: '/notifications', label: 'Notifications', icon: Bell, badge: 'notifications' },
      { to: '/account', label: 'My account', icon: User },
    ];
  }
  const c = auth.can;
  const items: (NavItem | false)[] = [
    c('dashboard.read') ? { to: '/home', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' }
      : { to: '/home', label: c('transport.drive') ? 'My bus trips' : 'Home', icon: c('transport.drive') ? Bus : Home, group: 'Overview' },
    c('reports.read') && { to: '/ask', label: 'Ask Vidya', icon: Sparkles, group: 'Overview' },
    { to: '/notifications', label: 'Notifications', icon: Bell, group: 'Overview', badge: 'notifications' },
    c('attendance.mark') && !c('attendance.mark_any') && { to: '/my-class', label: 'My class', icon: Users, group: 'Academics' },
    c('students.read') && { to: '/students', label: 'Students', icon: GraduationCap, group: 'Academics' },
    c('attendance.read') && { to: '/attendance', label: 'Attendance', icon: CalendarCheck, group: 'Academics' },
    c('academics.read') && { to: '/timetable', label: 'Timetable', icon: CalendarClock, group: 'Academics' },
    c('academics.read') && { to: '/homework', label: 'Homework', icon: NotebookPen, group: 'Academics' },
    (c('marks.enter') || c('exams.manage')) && { to: '/exams', label: 'Exams & marks', icon: Award, group: 'Academics' },
    (c('marks.enter') || c('exams.manage') || c('observation.manage')) && { to: '/academic', label: 'Academic desk', icon: ClipboardList, group: 'Academics' },
    c('exams.manage') && { to: '/incidents', label: 'Exam incidents', icon: ShieldAlert, group: 'Academics' },
    c('leave.decide') && { to: '/leaves', label: 'Leave requests', icon: CalendarOff, group: 'Academics' },
    c('counsellor.manage') && { to: '/counsellor', label: 'Counsellor desk', icon: HeartPulse, group: 'Academics' },
    c('fees.read') && { to: '/fees', label: 'Fees & invoices', icon: IndianRupee, group: 'Fees & Accounts' },
    c('fees.read') && { to: '/fees/payments', label: 'Payments', icon: ClipboardList, group: 'Fees & Accounts' },
    (c('reports.read') || c('fees.write')) && { to: '/accounts', label: 'Accounts', icon: ReceiptText, group: 'Fees & Accounts' },
    c('circulars.read') && { to: '/circulars', label: 'Circulars', icon: Megaphone, group: 'Communication', badge: 'circulars' },
    c('messages.use') && { to: '/messages', label: 'Messages', icon: MessageSquare, group: 'Communication' },
    (c('circulars.write') || c('fees.write') || c('marks.enter') || c('library.manage')) && { to: '/family', label: 'Parent services', icon: Layers, group: 'Communication' },
    c('pickup.verify') && { to: '/pickup', label: 'Pickup check', icon: QrCode, group: 'Communication' },
    c('transport.manage') && { to: '/transport', label: 'School buses', icon: Bus, group: 'Transport' },
    c('transport.manage') && { to: '/fuel', label: 'Fuel & service', icon: Fuel, group: 'Transport' },
    (c('office.manage') || c('pettycash.manage')) && { to: '/office', label: 'Front office', icon: PhoneCall, group: 'Campus' },
    c('library.manage') && { to: '/library', label: 'Library', icon: BookOpen, group: 'Campus' },
    c('hostel.manage') && { to: '/hostel', label: 'Hostel', icon: BedDouble, group: 'Campus' },
    c('canteen.manage') && { to: '/canteen', label: 'Canteen', icon: UtensilsCrossed, group: 'Campus' },
    c('store.manage') && { to: '/store', label: 'Store & maintenance', icon: Boxes, group: 'Campus' },
    c('sports.manage') && { to: '/sports', label: 'Sports & clubs', icon: Trophy, group: 'Campus' },
    c('health.manage') && { to: '/camp', label: 'Health camp', icon: HeartPulse, group: 'Campus' },
    c('security.patrol') && { to: '/patrol', label: 'Security patrol', icon: ScanLine, group: 'Campus' },
    (c('reports.read') || c('attendance.read')) && { to: '/reports', label: 'Reports', icon: FileBarChart, group: 'Reports' },
    c('users.read') && { to: '/staff', label: 'Staff & roles', icon: Users, group: 'HR' },
    { to: '/hr', label: 'Staff leave', icon: Briefcase, group: 'HR' },
    { to: '/payroll', label: c('hr.manage') ? 'Salary' : 'My salary', icon: IndianRupee, group: 'HR' },
    { to: '/desk', label: 'Staff desk', icon: UserCheck, group: 'HR' },
    c('leader.read') && { to: '/leader', label: 'Leadership', icon: Gauge, group: 'Administration' },
    c('academics.write') && { to: '/master', label: 'Master entry', icon: ListChecks, group: 'Administration' },
    c('academics.read') && { to: '/academics', label: 'Classes & calendar', icon: BookOpenCheck, group: 'Administration' },
    c('settings.read') && { to: '/settings', label: 'Settings', icon: Settings, group: 'Administration' },
    (c('settings.write') || c('students.write') || c('users.write') || c('exams.manage')) && { to: '/id-cards', label: 'ID & admit cards', icon: IdCard, group: 'Administration' },
    c('settings.write') && { to: '/biometric', label: 'Attendance machines', icon: ScanLine, group: 'Administration' },
    c('settings.write') && { to: '/subscription', label: 'Plan & billing', icon: CreditCard, group: 'Administration' },
    c('audit.read') && { to: '/audit', label: 'Audit log', icon: ShieldCheck, group: 'Administration' },
  ];
  return items.filter(Boolean) as NavItem[];
}

/** The four tabs beside the menu button of the phone's bottom bar. Everything else is in the menu. */
export function tabsFor(auth: Auth): NavItem[] {
  return allTabs(auth).filter(inPlan(auth));
}

function allTabs(auth: Auth): NavItem[] {
  if (auth.isPlatform) {
    return platformMenu(auth, [{ to: '/home', label: 'Schools', icon: Building2 }, { to: '/overview', label: 'Overview', icon: LayoutDashboard }, { to: '/billing', label: 'Billing', icon: IndianRupee }, { to: '/website', label: 'Website', icon: Globe }, { to: '/health', label: 'Health', icon: Activity }, { to: '/account', label: 'Profile', icon: User }]).slice(0, 4);
  }
  if (auth.isParent) {
    return [
      { to: '/home', label: 'Home', icon: Home },
      { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/fees', label: 'Fees', icon: IndianRupee },
      { to: '/circulars', label: 'Notices', icon: Megaphone, badge: 'circulars' },
    ];
  }
  const c = auth.can;
  const tabs: NavItem[] = [{ to: '/home', label: 'Home', icon: Home }];
  if (c('attendance.mark', 'attendance.mark_any') && !c('fees.write')) tabs.push({ to: '/attendance', label: 'Attendance', icon: CalendarCheck });
  if (c('homework.write') && !c('fees.read')) tabs.push({ to: '/homework', label: 'Homework', icon: NotebookPen });
  if (c('students.read')) tabs.push({ to: '/students', label: 'Students', icon: GraduationCap });
  if (c('fees.read')) tabs.push({ to: '/fees', label: 'Fees', icon: IndianRupee });
  // Roles with few screens get the common ones, so the bar is always full.
  const common: NavItem[] = [
    ...(c('circulars.read') ? [{ to: '/circulars', label: 'Notices', icon: Megaphone, badge: 'circulars' } as NavItem] : []),
    { to: '/notifications', label: 'Alerts', icon: Bell, badge: 'notifications' },
    { to: '/account', label: 'Profile', icon: User },
  ];
  return [...tabs, ...common].slice(0, 4);
}
