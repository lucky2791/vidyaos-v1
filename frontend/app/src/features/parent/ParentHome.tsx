import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, CalendarClock, CalendarOff, Award, HelpCircle, MessageSquare, QrCode, Bus, NotebookPen, ChevronRight, IndianRupee, Megaphone, PartyPopper } from 'lucide-react';
import { useApi } from '@/lib/query';
import { useAuth } from '@/lib/auth';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, inr, pct, STATUS_LABEL, timeAgo } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorState, Skeleton } from '@/ui';
import { Page } from '@/layout/Shell';
import { InstallCard, PushCard } from '@/features/account/Prompts';
import { ChildSwitcher, useChild } from './common';
import { Checkout } from './Checkout';
import { FeedbackCard } from './FeedbackCard';

export default function ParentHome() {
  const { me } = useAuth();
  const mobile = useIsMobile();
  const { child, select } = useChild();
  const q = useApi<any>(['parent-home'], '/parent/home', undefined, { refetchInterval: 120_000 });
  const [paying, setPaying] = useState<any | null>(null);
  const d = q.data;
  const kid = d?.children.find((c: any) => c.id === child?.id) ?? d?.children[0];
  const first = me!.user.name.split(' ')[0];

  if (q.error && !d) return <Page title={`Namaste, ${first}`}><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!d) return <Page title={`Namaste, ${first}`}><div className="col gap-12"><Skeleton h={190} r={22} /><Skeleton h={80} r={16} /><Skeleton h={160} r={16} /></div></Page>;
  if (!kid) return <Page title={`Namaste, ${first}`}><Empty title="No children linked">Please contact the school office to link your child to this number.</Empty></Page>;

  const inv = kid.nextInvoice;
  const hero = (
    <div className="m-hero">
      <div className="row gap-12">
        <Avatar size="lg" name={`${kid.firstName} ${kid.lastName}`} />
        <div className="grow">
          <div style={{ fontSize: 19, fontWeight: 750 }}>{kid.firstName} {kid.lastName}</div>
          <div className="muted small">{kid.className}-{kid.sectionName} · Roll {kid.rollNo ?? '—'}{kid.classTeacherName ? ` · ${kid.classTeacherName}` : ''}</div>
        </div>
      </div>
      <div className="row mt-12" style={{ gap: 8 }}>
        <Badge>{d.holiday ? `Holiday · ${d.holiday}` : kid.todayStatus ? `Today: ${STATUS_LABEL[kid.todayStatus]}` : 'Today: not marked yet'}</Badge>
      </div>
      <div className="m-stat-row">
        <div><div className="v">{pct(kid.yearPercent)}</div><div className="k">Attendance (year)</div></div>
        <div><div className="v">{inr(kid.duePaise)}</div><div className="k">Fees due</div></div>
        <div><div className="v">{d.unreadNotifications}</div><div className="k">New alerts</div></div>
      </div>
    </div>
  );

  const dueCard = inv ? (
    <div className="card card-pad col gap-12">
      <div className="row between">
        <div><div className="small muted">{inv.periodLabel} · {inv.number}</div><div className="bold num" style={{ fontSize: 24 }}>{inr(inv.balancePaise)}</div></div>
        <Badge tone={inv.status === 'overdue' ? 'bad' : 'info'}>{inv.status === 'overdue' ? 'Overdue' : `Due ${fmtDate(inv.dueDate, 'short')}`}</Badge>
      </div>
      {d.onlinePayments ? <Button variant="primary" size="lg" block icon={<IndianRupee />} onClick={() => setPaying({ ...inv, studentName: `${kid.firstName} ${kid.lastName}` })}>Pay {inr(inv.balancePaise)} now</Button>
        : <Alert tone="info">Please pay at the school fee counter.</Alert>}
    </div>
  ) : <Alert tone="ok" title="All fees paid">Nothing is due for {kid.firstName} right now.</Alert>;

  const quick = (
    <div className="grid grid-3" style={{ gap: 10, gridTemplateColumns: 'repeat(3, 1fr)' }}>
      {[
        { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
        { to: '/fees', label: 'Fees', icon: IndianRupee },
        { to: '/homework', label: 'Homework', icon: NotebookPen },
        { to: '/timetable', label: 'Timetable', icon: CalendarClock },
        { to: '/leaves', label: 'Leave', icon: CalendarOff },
        { to: '/results', label: 'Results', icon: Award },
        { to: '/messages', label: 'Messages', icon: MessageSquare },
        { to: '/pickup', label: 'Pickup', icon: QrCode },
        { to: '/bus', label: 'Bus', icon: Bus },
        { to: '/questions', label: 'Ask teacher', icon: HelpCircle },
      ].map((a) => (
        <Link key={a.to} to={a.to} className="card center" style={{ padding: '14px 8px', color: 'var(--text)' }}>
          <span className="m-icon" style={{ margin: '0 auto 6px' }}><a.icon /></span><span className="small bold">{a.label}</span>
        </Link>
      ))}
    </div>
  );

  const circulars = (
    <div className="m-list">
      {d.circulars.length === 0 ? <Empty title="No circulars yet" /> : d.circulars.map((c: any) => (
        <Link key={c.id} to={`/circulars/${c.id}`} className="m-item">
          <span className="m-icon"><Megaphone /></span>
          <div className="grow" style={{ minWidth: 0 }}><div className="t ellipsis">{c.title}</div><div className="s ellipsis">{timeAgo(c.publishedAt)} · {c.preview}</div></div>
          {!c.readAt && <span className="dot" style={{ color: 'var(--brand)' }} aria-label="Unread" />}
          <ChevronRight className="chev" />
        </Link>
      ))}
    </div>
  );

  return (
    <Page title={`Namaste, ${first}`} sub={fmtDate(d.today, 'long')}>
      <div className="col gap-12">
        <ChildSwitcher kids={me!.children} value={kid.id} onChange={select} />
        {d.holiday && <Alert tone="info"><span className="row gap-4"><PartyPopper size={14} />School is closed today for {d.holiday}.</span></Alert>}
        {mobile ? (
          <>
            {hero}
            <PushCard compact />
            <InstallCard compact />
            {dueCard}
            {quick}
            <div className="m-section-title">Latest from school <Link to="/circulars" className="small">See all</Link></div>
            {circulars}
            <FeedbackCard />
          </>
        ) : (
          <div className="grid grid-3">
            <div className="span-2 col gap-12">{hero}<PushCard /><Card title="Latest from school" pad={false} actions={<Link to="/circulars" className="btn btn-ghost btn-sm">See all</Link>}>{circulars}</Card></div>
            <div className="col gap-12"><InstallCard />{dueCard}{quick}<FeedbackCard /></div>
          </div>
        )}
      </div>
      {paying && <Checkout invoice={paying} onClose={() => setPaying(null)} />}
    </Page>
  );
}

