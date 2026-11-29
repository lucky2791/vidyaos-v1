import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CalendarCheck, CheckCircle2, ChevronRight, Clock, GraduationCap, IndianRupee, Megaphone, Plus, TrendingUp, Wallet,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, fmtDateTime, fullName, inr, inrShort, METHOD_LABEL, pct, timeAgo } from '@/lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorState, Meter, Skeleton, Stat } from '@/ui';
import { BarChart, Donut, LineChart } from '@/ui/charts';
import { Page } from '@/layout/Shell';
import { InstallCard, PushCard } from '@/features/account/Prompts';
import { usePrefetchRosters } from '@/features/attendance/AttendancePage';
import { ApprovalsCard } from './Approvals';

export default function Dashboard() {
  const { me, can } = useAuth();
  const mobile = useIsMobile();
  const q = useApi<any>(['dashboard'], '/dashboard', undefined, { refetchInterval: 60_000 });
  usePrefetchRosters(); // teachers can mark attendance offline right away
  const d = q.data;
  const teacherView = me?.role.key === 'teacher';
  const hello = greeting();

  if (q.error && !d) return <Page title="Dashboard"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!d) return <Page title="Dashboard"><div className="grid grid-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h={110} r={16} />)}</div></Page>;

  const att = d.attendance;
  const fees = d.fees;
  // Both come from data already on this screen: nothing is estimated.
  const daily: number[] = att?.trend?.map((t: any) => Number(t.percent)) ?? [];
  const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  // Not shown beside an empty figure (a holiday, or nothing marked yet).
  const attendanceChange = daily.length >= 14 && att?.presentPercent != null
    ? { value: average(daily.slice(-7)) - average(daily.slice(-14, -7)), unit: ' pts', note: 'last 7 school days compared with the 7 before' }
    : undefined;
  const months: number[] = fees?.monthly?.map((m: any) => Number(m.collectedPaise)) ?? [];
  const sub = `${fmtDate(d.today, 'long')}${att?.holiday ? ` · Holiday: ${att.holiday}` : ''}`;

  if (mobile) {
    return (
      <Page title={`${hello}, ${me!.user.name.split(' ').filter((w) => !/\./.test(w))[0] ?? ''}`} sub={sub}>
        <div className="col gap-12">
          <PushCard compact />
          <InstallCard compact />
          <ApprovalsCard />
          {att && (
            <div className="m-hero">
              <div className="row between"><span className="bold">Today's attendance</span><Badge>{att.sectionsMarked}/{att.sectionsTotal} sections</Badge></div>
              <div style={{ fontSize: 38, fontWeight: 800, letterSpacing: '-0.03em', marginTop: 6 }}>{pct(att.presentPercent)}</div>
              <div className="muted small">{att.studentsMarked} of {att.studentsTotal} students marked</div>
              <div className="m-stat-row">
                {fees ? (
                  <>
                    <div><div className="v">{inrShort(fees.collectedTodayPaise)}</div><div className="k">Collected today</div></div>
                    <div><div className="v">{inrShort(fees.collectedMonthPaise)}</div><div className="k">This month</div></div>
                    <div><div className="v">{fees.overdueStudents}</div><div className="k">Overdue</div></div>
                  </>
                ) : (
                  <>
                    <div><div className="v">{att.sections.length}</div><div className="k">My sections</div></div>
                    <div><div className="v">{att.lowAttendance.length}</div><div className="k">Below {att.lowThreshold}%</div></div>
                    <div><div className="v">{d.comms.unreadNotifications}</div><div className="k">Alerts</div></div>
                  </>
                )}
              </div>
            </div>
          )}

          {can('attendance.mark', 'attendance.mark_any') && att && <SectionsToMark sections={att.sections} mine={teacherView} />}

          {fees && (
            <>
              <div className="m-section-title">Fees</div>
              <div className="m-kpis">
                <div className="card"><div className="k">Outstanding</div><div className="v">{inrShort(fees.outstandingPaise)}</div></div>
                <div className="card"><div className="k">Overdue</div><div className="v" style={{ color: 'var(--bad)' }}>{inrShort(fees.overduePaise)}</div></div>
              </div>
              <div className="card card-pad"><div className="small bold muted">Collection · last 6 months</div><BarChart ariaLabel="Monthly fee collection" data={fees.monthly.map((m: any) => ({ label: m.label, value: m.collectedPaise / 100, hint: inr(m.collectedPaise) }))} format={(v) => inrShort(v * 100)} height={200} /></div>
              <div className="m-section-title">Recent payments <Link to="/fees/payments" className="small">See all</Link></div>
              <div className="m-list">
                {fees.recent.map((p: any) => (
                  <div className="m-item" key={p.id}>
                    <Avatar name={fullName(p)} />
                    <div className="grow"><div className="t">{fullName(p)}</div><div className="s">{p.className} · {METHOD_LABEL[p.method]} · {timeAgo(p.paidAt)}</div></div>
                    <div className="bold num">{inr(p.amountPaise)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
          {att && att.lowAttendance.length > 0 && <LowAttendanceList items={att.lowAttendance} threshold={att.lowThreshold} />}
          <CircularsMini items={d.comms.circulars} />
        </div>
      </Page>
    );
  }

  // ── Desktop ────────────────────────────────────────────────────────────
  return (
    <Page title={`${hello}, ${me!.user.name.split(' ').filter((w) => !/\./.test(w))[0] ?? ''}`} sub={sub}
      actions={<>
        {can('attendance.mark', 'attendance.mark_any') && <Link to="/attendance" className="btn"><CalendarCheck />Attendance</Link>}
        {can('circulars.write') && <Link to="/circulars?new=1" className="btn"><Megaphone />New circular</Link>}
        {can('students.write') && <Link to="/students?new=1" className="btn btn-primary"><Plus />Admit student</Link>}
      </>}>
      <div className="stack">
        <PushCard />
        <ApprovalsCard />
        <div className="grid grid-4">
          {d.students && <Stat icon={<GraduationCap />} label="Active students" value={d.students.active.toLocaleString('en-IN')} sub={`${d.students.newThisMonth} new this month · ${d.students.girls} girls, ${d.students.boys} boys`} />}
          {att && (
            <Stat icon={<CalendarCheck />} label="Present today" value={pct(att.presentPercent)} change={attendanceChange} sub={`${att.sectionsMarked} of ${att.sectionsTotal} sections fully marked`}>
              <Meter value={att.sectionsTotal ? (100 * att.sectionsMarked) / att.sectionsTotal : 0} />
            </Stat>
          )}
          {fees && <Stat icon={<Wallet />} label="Collected this month" value={inrShort(fees.collectedMonthPaise)} sub={`${inr(fees.collectedTodayPaise)} today · line: last ${months.length} months`} spark={months} />}
          {fees && <Stat icon={<IndianRupee />} label="Outstanding" value={inrShort(fees.outstandingPaise)} sub={<span style={{ color: 'var(--bad)' }}>{inrShort(fees.overduePaise)} overdue · {fees.overdueStudents} students</span>} />}
          {!fees && att && <Stat icon={<AlertTriangle />} label={`Below ${att.lowThreshold}% (30 days)`} value={att.lowAttendance.length} sub="Students needing follow-up" />}
          {!fees && <Stat icon={<Megaphone />} label="Unread alerts" value={d.comms.unreadNotifications} sub="Notifications for you" />}
        </div>

        {can('attendance.mark', 'attendance.mark_any') && att && teacherView && <SectionsToMark sections={att.sections} mine />}

        <div className="grid grid-3">
          {fees && (
            <Card className="span-2" title="Fee collection" actions={<Link to="/reports?tab=collection" className="btn btn-ghost btn-sm">Report <ArrowRight /></Link>}>
              <BarChart ariaLabel="Monthly fee collection" data={fees.monthly.map((m: any) => ({ label: m.label, value: m.collectedPaise / 100, hint: inr(m.collectedPaise) }))} format={(v) => inrShort(v * 100)} />
            </Card>
          )}
          {fees && (
            <Card title="This month by method">
              {fees.methods.length ? <Donut data={fees.methods.map((m: any) => ({ label: METHOD_LABEL[m.method], value: m.amountPaise }))} format={(v) => inrShort(v)} center={<div><div className="bold">{inrShort(fees.collectedMonthPaise)}</div><div className="tiny muted">collected</div></div>} /> : <Empty title="No payments yet" />}
            </Card>
          )}
          {att && (
            <Card className={fees ? 'span-2' : 'span-2'} title="Attendance · last 30 days" actions={<Link to="/reports" className="btn btn-ghost btn-sm">Report <ArrowRight /></Link>}>
              {att.trend.length ? <LineChart ariaLabel="Daily attendance percentage" min={60} max={100} data={att.trend.map((t: any) => ({ label: fmtDate(t.date, 'short'), value: Number(t.percent) }))} format={(v) => `${Math.round(v)}%`} /> : <Empty title="No attendance yet" />}
            </Card>
          )}
          {att && <LowAttendanceCard items={att.lowAttendance} threshold={att.lowThreshold} />}
          {att && !teacherView && (
            <Card className="span-2" title="Today by section" actions={<Link to="/attendance" className="btn btn-ghost btn-sm">Open <ArrowRight /></Link>} pad={false}>
              <div className="table-wrap" style={{ maxHeight: 360 }}>
                <table className="table">
                  <thead><tr><th>Section</th><th>Teacher status</th><th className="t-right">Present</th><th style={{ width: 160 }}>Marked</th></tr></thead>
                  <tbody>
                    {att.sections.map((s: any) => {
                      const done = s.total > 0 && s.marked >= s.total;
                      return (
                        <tr key={s.id}>
                          <td className="bold">{s.className}-{s.name}</td>
                          <td>{done ? <Badge tone="ok" dot>Marked</Badge> : s.marked ? <Badge tone="warn" dot>Partly</Badge> : <Badge tone="bad" dot>Pending</Badge>}</td>
                          <td className="t-right num">{s.marked ? `${s.present}/${s.marked}` : '—'}</td>
                          <td><Meter value={s.total ? (100 * s.marked) / s.total : 0} tone={done ? 'ok' : 'warn'} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {fees && (
            <Card title="Top overdue" actions={<Link to="/reports?tab=defaulters" className="btn btn-ghost btn-sm">All <ArrowRight /></Link>} pad={false}>
              {fees.defaulters.length === 0 ? <Empty icon={<CheckCircle2 />} title="No overdue fees" /> : (
                <div>{fees.defaulters.map((s: any) => (
                  <Link key={s.id} to={`/students/${s.id}`} className="m-item" style={{ minHeight: 54 }}>
                    <div className="grow"><div className="bold small">{fullName(s)}</div><div className="tiny muted">{s.className}-{s.sectionName} · since {fmtDate(s.oldestDue, 'short')}</div></div>
                    <span className="bold num" style={{ color: 'var(--bad)' }}>{inr(s.duePaise)}</span>
                  </Link>
                ))}</div>
              )}
            </Card>
          )}
          {fees && (
            <Card className="span-2" title="Recent payments" actions={<Link to="/fees/payments" className="btn btn-ghost btn-sm">All payments <ArrowRight /></Link>} pad={false}>
              <table className="table">
                <thead><tr><th>Receipt</th><th>Student</th><th>Method</th><th>When</th><th className="t-right">Amount</th></tr></thead>
                <tbody>{fees.recent.map((p: any) => (
                  <tr key={p.id}><td className="mono">{p.receiptNo}</td><td>{fullName(p)} <span className="muted small">· {p.className}</span></td><td>{METHOD_LABEL[p.method]}</td><td className="muted">{fmtDateTime(p.paidAt)}</td><td className="t-right bold num">{inr(p.amountPaise)}</td></tr>
                ))}</tbody>
              </table>
            </Card>
          )}
          {d.students && (
            <Card title="Students by class">
              <BarChart ariaLabel="Students per class" height={200} data={d.students.byClass.map((c: any) => ({ label: c.name.replace('Class ', ''), value: c.students }))} />
            </Card>
          )}
          <CircularsCard items={d.comms.circulars} />
        </div>
      </div>
    </Page>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function SectionsToMark({ sections, mine }: { sections: any[]; mine?: boolean }) {
  const navigate = useNavigate();
  const mobile = useIsMobile();
  const list = mine ? sections : sections.filter((s) => s.marked < s.total).slice(0, 4);
  if (!list.length) return null;
  const body = list.map((s) => {
    const done = s.total > 0 && s.marked >= s.total;
    return (
      <button key={s.id} className="m-item" onClick={() => navigate(`/attendance/mark/${s.id}`)}>
        <span className="m-icon" style={done ? { background: 'var(--ok-bg)', color: 'var(--ok)' } : undefined}>{done ? <CheckCircle2 /> : <Clock />}</span>
        <span className="grow"><span className="t" style={{ display: 'block' }}>{s.className}-{s.name}</span><span className="s">{done ? `Marked · ${s.present}/${s.total} present` : `${s.total - s.marked} students left to mark`}</span></span>
        {!done && <Badge tone="warn">Mark now</Badge>}
        <ChevronRight className="chev" />
      </button>
    );
  });
  if (mobile) return <><div className="m-section-title">{mine ? 'My classes today' : 'Waiting for attendance'}</div><div className="m-list">{body}</div></>;
  return <Card title={mine ? 'My classes today' : 'Waiting for attendance'} pad={false}><div>{body}</div></Card>;
}

function LowAttendanceList({ items, threshold }: { items: any[]; threshold: number }) {
  return (
    <>
      <div className="m-section-title">Below {threshold}% attendance</div>
      <div className="m-list">
        {items.map((s) => (
          <Link key={s.id} to={`/students/${s.id}`} className="m-item">
            <Avatar name={fullName(s)} />
            <div className="grow"><div className="t">{fullName(s)}</div><div className="s">{s.className}-{s.sectionName}</div></div>
            <Badge tone="bad">{pct(s.percent)}</Badge>
          </Link>
        ))}
      </div>
    </>
  );
}

function LowAttendanceCard({ items, threshold }: { items: any[]; threshold: number }) {
  return (
    <Card title={<h2 className="row"><TrendingUp size={16} />Below {threshold}% (30 days)</h2>} pad={false}>
      {items.length === 0 ? <Empty icon={<CheckCircle2 />} title="Everyone is above the threshold" /> : (
        <div>{items.map((s) => (
          <Link key={s.id} to={`/students/${s.id}`} className="m-item" style={{ minHeight: 52 }}>
            <Avatar size="sm" name={fullName(s)} />
            <div className="grow"><div className="bold small">{fullName(s)}</div><div className="tiny muted">{s.className}-{s.sectionName}</div></div>
            <Badge tone="bad">{pct(s.percent)}</Badge>
          </Link>
        ))}</div>
      )}
    </Card>
  );
}

function CircularsMini({ items }: { items: any[] }) {
  if (!items.length) return null;
  return (
    <>
      <div className="m-section-title">Latest circulars <Link to="/circulars" className="small">All</Link></div>
      <div className="m-list">{items.map((c) => (
        <Link key={c.id} to={`/circulars/${c.id}`} className="m-item">
          <span className="m-icon"><Megaphone /></span>
          <div className="grow"><div className="t ellipsis">{c.title}</div><div className="s">{timeAgo(c.publishedAt)}</div></div>
          {c.priority !== 'normal' && <Badge tone={c.priority === 'urgent' ? 'bad' : 'warn'}>{c.priority}</Badge>}
        </Link>
      ))}</div>
    </>
  );
}

function CircularsCard({ items }: { items: any[] }) {
  return (
    <Card title="Latest circulars" actions={<Link to="/circulars" className="btn btn-ghost btn-sm">All <ArrowRight /></Link>} pad={false}>
      {items.length === 0 ? <Empty title="No circulars yet" /> : items.map((c) => (
        <Link key={c.id} to={`/circulars/${c.id}`} className="m-item" style={{ minHeight: 52 }}>
          <div className="grow"><div className="bold small ellipsis">{c.title}</div><div className="tiny muted">{timeAgo(c.publishedAt)}</div></div>
          {c.priority !== 'normal' && <Badge tone={c.priority === 'urgent' ? 'bad' : 'warn'}>{c.priority}</Badge>}
        </Link>
      ))}
    </Card>
  );
}

