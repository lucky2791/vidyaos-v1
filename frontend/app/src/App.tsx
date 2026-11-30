import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { useIsMobile } from './lib/hooks';
import { DesktopShell, MobileShell } from './layout/Shell';
import { Empty, Spinner } from './ui';
import { LoginPage } from './features/auth/LoginPage';

// Screens are split into chunks; the service worker precaches all of them for offline use.
const Dashboard = lazy(() => import('./features/dashboard/Dashboard'));
const ParentHome = lazy(() => import('./features/parent/ParentHome'));
const ParentAttendance = lazy(() => import('./features/parent/ParentAttendance'));
const ParentFees = lazy(() => import('./features/parent/ParentFees'));
const StudentsPage = lazy(() => import('./features/students/StudentsPage'));
const StudentDetail = lazy(() => import('./features/students/StudentDetail'));
const AttendancePage = lazy(() => import('./features/attendance/AttendancePage'));
const MarkAttendance = lazy(() => import('./features/attendance/MarkAttendance'));
const InvoicesPage = lazy(() => import('./features/fees/InvoicesPage'));
const InvoiceDetail = lazy(() => import('./features/fees/InvoiceDetail'));
const PaymentsPage = lazy(() => import('./features/fees/PaymentsPage'));
const FeeStructurePage = lazy(() => import('./features/fees/FeeStructurePage'));
const CircularsPage = lazy(() => import('./features/circulars/CircularsPage'));
const CircularDetail = lazy(() => import('./features/circulars/CircularDetail'));
const ReportsPage = lazy(() => import('./features/reports/ReportsPage'));
const StaffPage = lazy(() => import('./features/staff/StaffPage'));
const AcademicsPage = lazy(() => import('./features/academics/AcademicsPage'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));
const AuditPage = lazy(() => import('./features/audit/AuditPage'));
const NotificationsPage = lazy(() => import('./features/notifications/NotificationsPage'));
const AccountPage = lazy(() => import('./features/account/AccountPage'));
const MorePage = lazy(() => import('./features/account/MorePage'));
const SchoolsPage = lazy(() => import('./features/platform/SchoolsPage'));
const TimetablePage = lazy(() => import('./features/timetable/TimetablePage'));
const HomeworkPage = lazy(() => import('./features/homework/HomeworkPage'));
const LeavePage = lazy(() => import('./features/leave/LeavePage'));
const ExamsPage = lazy(() => import('./features/exams/ExamsPage'));
const ExamDetail = lazy(() => import('./features/exams/ExamDetail'));
const MarksEntry = lazy(() => import('./features/exams/MarksEntry'));
const ParentResults = lazy(() => import('./features/exams/ParentResults'));
const MessagesPage = lazy(() => import('./features/messages/MessagesPage'));
const HrPage = lazy(() => import('./features/hr/HrPage'));
const PickupPage = lazy(() => import('./features/pickup/PickupPage'));
const IntegrationsPage = lazy(() => import('./features/platform/IntegrationsPage'));
const DriverPage = lazy(() => import('./features/transport/DriverPage'));
const TransportPage = lazy(() => import('./features/transport/TransportPage'));
const ParentBus = lazy(() => import('./features/transport/ParentBus'));
const AskPage = lazy(() => import('./features/ask/AskPage'));
const HealthPage = lazy(() => import('./features/platform/HealthPage'));
const OverviewPage = lazy(() => import('./features/platform/OverviewPage'));
const SchoolDetail = lazy(() => import('./features/platform/SchoolDetail'));
const BillingPage = lazy(() => import('./features/platform/BillingPage'));
const RevenuePage = lazy(() => import('./features/platform/RevenuePage'));
const AccountsPage = lazy(() => import('./features/accounts/AccountsPage'));
const MyClassPage = lazy(() => import('./features/teacher/MyClassPage'));
const AnnouncePage = lazy(() => import('./features/platform/AnnouncePage'));
const AdminsPage = lazy(() => import('./features/platform/AdminsPage'));
const PlatformAudit = lazy(() => import('./features/platform/PlatformAudit'));
const PlansPage = lazy(() => import('./features/platform/PlansPage'));
const WebsitePage = lazy(() => import('./features/platform/WebsitePage'));
const SubscriptionPage = lazy(() => import('./features/settings/SubscriptionPage'));
const RegisterPage = lazy(() => import('./features/auth/RegisterPage'));

function Guard({ perm, children }: { perm: string[]; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(...perm)) return <Empty title="No access">Your role does not include this section. Ask your school admin if you need it.</Empty>;
  return <>{children}</>;
}

/** The service worker asks an open window to navigate (notification tap). */
function useSwNavigation() {
  const navigate = useNavigate();
  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.data?.type === 'NAVIGATE') navigate(new URL(e.data.url).pathname + new URL(e.data.url).search);
    };
    navigator.serviceWorker?.addEventListener('message', h);
    return () => navigator.serviceWorker?.removeEventListener('message', h);
  }, [navigate]);
}

export function App() {
  const auth = useAuth();
  const mobile = useIsMobile();
  useSwNavigation();

  if (auth.status === 'loading') {
    return <div style={{ display: 'grid', placeItems: 'center', height: '100dvh' }}><img src="/icons/logo-full.png" alt="VidyaOS" style={{ width: 220, opacity: 0.95 }} /></div>;
  }
  if (auth.status === 'anon') {
    return (
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Navigate to={`/login${window.location.search}`} replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="*" element={<LoginPage />} />
        </Routes>
      </Suspense>
    );
  }

  const Shell = mobile ? MobileShell : DesktopShell;
  const routes = auth.isPlatform ? (
    <>
      <Route path="/home" element={<SchoolsPage />} />
      <Route path="/integrations" element={<IntegrationsPage />} />
      <Route path="/health" element={<HealthPage />} />
      <Route path="/overview" element={<OverviewPage />} />
      <Route path="/schools/:id" element={<SchoolDetail />} />
      <Route path="/billing" element={<BillingPage />} />
      <Route path="/revenue" element={<RevenuePage />} />
      <Route path="/plans" element={<PlansPage />} />
      <Route path="/announcements" element={<AnnouncePage />} />
      <Route path="/admins" element={<AdminsPage />} />
      <Route path="/website" element={<WebsitePage />} />
      <Route path="/platform-audit" element={<PlatformAudit />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/more" element={<MorePage />} />
    </>
  ) : auth.isParent ? (
    <>
      <Route path="/home" element={<ParentHome />} />
      <Route path="/attendance" element={<ParentAttendance />} />
      <Route path="/fees" element={<ParentFees />} />
      <Route path="/timetable" element={<TimetablePage />} />
      <Route path="/homework" element={<HomeworkPage />} />
      <Route path="/leaves" element={<LeavePage />} />
      <Route path="/results" element={<ParentResults />} />
      <Route path="/pickup" element={<PickupPage />} />
      <Route path="/bus" element={<ParentBus />} />
      <Route path="/messages" element={<MessagesPage />} />
      <Route path="/circulars" element={<CircularsPage />} />
      <Route path="/circulars/:id" element={<CircularDetail />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/more" element={<MorePage />} />
    </>
  ) : (
    <>
      {/* A driver has no dashboard: their home is the trip screen. */}
      <Route path="/home" element={!auth.can('dashboard.read') && auth.can('transport.drive') ? <DriverPage /> : <Dashboard />} />
      <Route path="/drive" element={<Guard perm={['transport.drive']}><DriverPage /></Guard>} />
      <Route path="/transport" element={<Guard perm={['transport.manage']}><TransportPage /></Guard>} />
      <Route path="/ask" element={<Guard perm={['reports.read']}><AskPage /></Guard>} />
      <Route path="/students" element={<Guard perm={['students.read']}><StudentsPage /></Guard>} />
      <Route path="/students/:id" element={<Guard perm={['students.read']}><StudentDetail /></Guard>} />
      <Route path="/attendance" element={<Guard perm={['attendance.read']}><AttendancePage /></Guard>} />
      <Route path="/attendance/mark/:sectionId" element={<Guard perm={['attendance.read']}><MarkAttendance /></Guard>} />
      <Route path="/fees" element={<Guard perm={['fees.read']}><InvoicesPage /></Guard>} />
      <Route path="/fees/invoices/:id" element={<Guard perm={['fees.read']}><InvoiceDetail /></Guard>} />
      <Route path="/fees/payments" element={<Guard perm={['fees.read']}><PaymentsPage /></Guard>} />
      <Route path="/accounts" element={<Guard perm={['reports.read', 'fees.write', 'settings.write']}><AccountsPage /></Guard>} />
      <Route path="/my-class" element={<Guard perm={['attendance.mark']}><MyClassPage /></Guard>} />
      <Route path="/fees/structure" element={<Guard perm={['fees.read']}><FeeStructurePage /></Guard>} />
      <Route path="/circulars" element={<Guard perm={['circulars.read']}><CircularsPage /></Guard>} />
      <Route path="/circulars/:id" element={<Guard perm={['circulars.read']}><CircularDetail /></Guard>} />
      <Route path="/timetable" element={<Guard perm={['academics.read']}><TimetablePage /></Guard>} />
      <Route path="/homework" element={<Guard perm={['academics.read']}><HomeworkPage /></Guard>} />
      <Route path="/leaves" element={<Guard perm={['leave.decide']}><LeavePage /></Guard>} />
      <Route path="/exams" element={<Guard perm={['marks.enter', 'exams.manage']}><ExamsPage /></Guard>} />
      <Route path="/exams/:id" element={<Guard perm={['marks.enter', 'exams.manage']}><ExamDetail /></Guard>} />
      <Route path="/exams/:id/marks/:paperId/:sectionId" element={<Guard perm={['marks.enter', 'exams.manage']}><MarksEntry /></Guard>} />
      <Route path="/messages" element={<Guard perm={['messages.use']}><MessagesPage /></Guard>} />
      <Route path="/messages/:studentId" element={<Guard perm={['messages.use']}><MessagesPage /></Guard>} />
      <Route path="/hr" element={<HrPage />} />
      <Route path="/pickup" element={<Guard perm={['pickup.verify']}><PickupPage /></Guard>} />
      <Route path="/reports" element={<Guard perm={['reports.read', 'attendance.read']}><ReportsPage /></Guard>} />
      <Route path="/staff" element={<Guard perm={['users.read']}><StaffPage /></Guard>} />
      <Route path="/academics" element={<Guard perm={['academics.read']}><AcademicsPage /></Guard>} />
      <Route path="/settings" element={<Guard perm={['settings.read']}><SettingsPage /></Guard>} />
      <Route path="/subscription" element={<Guard perm={['settings.write']}><SubscriptionPage /></Guard>} />
      <Route path="/audit" element={<Guard perm={['audit.read']}><AuditPage /></Guard>} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/more" element={<MorePage />} />
    </>
  );

  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Routes>
          {routes}
          {/* Includes "/", which is the website when one shares this address. */}
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  );
}
