import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, CalendarOff, CheckCircle2, ChevronRight, GraduationCap, MessageSquare, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Button, Card, useToast } from '@/ui';

interface Pending { id: string; type: 'student' | 'staff'; title: string; fromDate: string; toDate: string; reason: string }
interface Approvals { leaves: Pending[]; leaveTotal: number; draftExams: number; unreadMessages: number; unmarkedSections: number }

const days = (l: Pending) => (l.fromDate === l.toDate ? fmtDate(l.fromDate, 'short') : `${fmtDate(l.fromDate, 'short')} – ${fmtDate(l.toDate, 'short')}`);

function Shortcut({ to, icon: Icon, label }: { to: string; icon: LucideIcon; label: string }) {
  return (
    <Link to={to} className="m-item" style={{ minHeight: 52 }}>
      <span className="m-icon"><Icon /></span><span className="grow t">{label}</span><ChevronRight className="chev" />
    </Link>
  );
}

/** What the owner or principal still has to act on, with leave approval in place. */
export function ApprovalsCard() {
  const { can } = useAuth();
  return can('hr.manage') ? <Content /> : null;
}

function Content() {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const q = useApi<Approvals>(['approvals'], '/approvals', undefined, { staleTime: 0, refetchInterval: 60_000 });
  const d = q.data;
  if (!d) return null;

  const decide = async (l: Pending, decision: 'approved' | 'rejected') => {
    setBusy(l.id);
    try {
      await api(l.type === 'student' ? `/leaves/${l.id}/decide` : `/hr/leaves/${l.id}/decide`, { body: { decision } });
      toast.ok(`Leave ${decision}`);
    } catch (e) { toast.error(e); }
    await qc.invalidateQueries({ queryKey: ['approvals'] });
    void qc.invalidateQueries({ queryKey: ['leaves'] });
    void qc.invalidateQueries({ queryKey: ['hr'] });
    setBusy('');
  };
  const nothing = !d.leaveTotal && !d.draftExams && !d.unreadMessages && !d.unmarkedSections;

  return (
    <Card title="Waiting for you" pad={false}>
      {nothing && <div className="m-item" style={{ cursor: 'default', minHeight: 52 }}><span className="m-icon" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}><CheckCircle2 /></span><span className="grow t">Nothing pending</span></div>}
      {d.leaves.map((l) => (
        <div key={l.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
          <div className="grow" style={{ minWidth: 180 }}>
            <div className="t">{l.title}</div>
            <div className="s ellipsis">{l.type === 'staff' ? 'Staff leave' : 'Student leave'} · {days(l)} · {l.reason}</div>
          </div>
          <div className="row">
            <Button size="sm" disabled={busy === l.id} onClick={() => decide(l, 'rejected')}>Reject</Button>
            <Button size="sm" variant="primary" loading={busy === l.id} onClick={() => decide(l, 'approved')}>Approve</Button>
          </div>
        </div>
      ))}
      {d.leaveTotal > d.leaves.length && <Shortcut to="/leaves" icon={CalendarOff} label={`${d.leaveTotal - d.leaves.length} more leave requests`} />}
      {d.unmarkedSections > 0 && <Shortcut to="/attendance" icon={CalendarCheck} label={`${d.unmarkedSections} sections without attendance today`} />}
      {d.unreadMessages > 0 && <Shortcut to="/messages" icon={MessageSquare} label={`${d.unreadMessages} unread parent messages`} />}
      {d.draftExams > 0 && <Shortcut to="/exams" icon={GraduationCap} label={`${d.draftExams} exams with marks not yet published`} />}
    </Card>
  );
}
