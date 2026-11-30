import {
  Bell, BookOpenCheck, Building2, CalendarCheck, CalendarClock, NotebookPen, CalendarOff, Award, MessageSquare, Briefcase, QrCode, KeyRound, Bus, Sparkles, Activity, Tags, ClipboardList, FileBarChart, GraduationCap, Home, IndianRupee,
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
  '/transport': 'transport', '/bus': 'transport', '/pickup': 'pickup', '/hr': 'hr', '/ask': 'ai',
};
const inPlan = (auth: Auth) => (item: NavItem) => !auth.me?.excludedModules?.includes(MODULE_OF[item.to] ?? '');

export function navFor(auth: Auth): NavItem[] {
  return allNav(auth).filter(inPlan(auth));
}

function allNav(auth: Auth): NavItem[] {
  if (auth.isPlatform) {
    return [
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
    ];
  }
  if (auth.isParent) {
    return [
      { to: '/home', label: 'Home', icon: Home },
      { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/fees', label: 'Fees', icon: IndianRupee },
      { to: '/homework', label: 'Homework', icon: NotebookPen },
      { to: '/timetable', label: 'Timetable', icon: CalendarClock },
      { to: '/leaves', label: 'Leave', icon: CalendarOff },
      { to: '/results', label: 'Results', icon: Award },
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
    c('attendance.mark') && !c('attendance.mark_any') && { to: '/my-class', label: 'My class', icon: Users, group: 'School' },
    c('students.read') && { to: '/students', label: 'Students', icon: GraduationCap, group: 'School' },
    c('attendance.read') && { to: '/attendance', label: 'Attendance', icon: CalendarCheck, group: 'School' },
    c('academics.read') && { to: '/timetable', label: 'Timetable', icon: CalendarClock, group: 'School' },
    c('academics.read') && { to: '/homework', label: 'Homework', icon: NotebookPen, group: 'School' },
    c('leave.decide') && { to: '/leaves', label: 'Leave requests', icon: CalendarOff, group: 'School' },
    (c('marks.enter') || c('exams.manage')) && { to: '/exams', label: 'Exams & marks', icon: Award, group: 'School' },
    c('messages.use') && { to: '/messages', label: 'Messages', icon: MessageSquare, group: 'School' },
    c('pickup.verify') && { to: '/pickup', label: 'Pickup check', icon: QrCode, group: 'School' },
    c('transport.manage') && { to: '/transport', label: 'School buses', icon: Bus, group: 'School' },
    c('fees.read') && { to: '/fees', label: 'Fees & invoices', icon: IndianRupee, group: 'School' },
    c('fees.read') && { to: '/fees/payments', label: 'Payments', icon: ClipboardList, group: 'School' },
    (c('reports.read') || c('fees.write')) && { to: '/accounts', label: 'Accounts', icon: ReceiptText, group: 'School' },
    c('circulars.read') && { to: '/circulars', label: 'Circulars', icon: Megaphone, group: 'School', badge: 'circulars' },
    (c('reports.read') || c('attendance.read')) && { to: '/reports', label: 'Reports', icon: FileBarChart, group: 'School' },
    { to: '/hr', label: 'Staff leave', icon: Briefcase, group: 'Administration' },
    c('users.read') && { to: '/staff', label: 'Staff & roles', icon: Users, group: 'Administration' },
    c('academics.read') && { to: '/academics', label: 'Classes & calendar', icon: BookOpenCheck, group: 'Administration' },
    c('settings.read') && { to: '/settings', label: 'Settings', icon: Settings, group: 'Administration' },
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
    return [{ to: '/home', label: 'Schools', icon: Building2 }, { to: '/overview', label: 'Overview', icon: LayoutDashboard }, { to: '/billing', label: 'Billing', icon: IndianRupee }, { to: '/health', label: 'Health', icon: Activity }];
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
