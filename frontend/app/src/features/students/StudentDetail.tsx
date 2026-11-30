import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Phone, Plus, Trash2, UserRound } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, fullName, inr, INVOICE_TONE, pct, timeAgo, todayLocal } from '@/lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, Spinner, Tabs, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { StudentForm } from './StudentForm';
import Certificates from './Certificates';
import StudentNotes from './StudentNotes';
import StudentFees from '../fees/StudentFees';
import { MonthCalendar } from '../attendance/MonthCalendar';

export default function StudentDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const mobile = useIsMobile();
  const q = useApi<any>(['student', id], `/students/${id}`);
  const [tab, setTab] = useState<'overview' | 'attendance' | 'fees'>('overview');
  const [editing, setEditing] = useState(false);
  const s = q.data;

  if (q.error && !s) return <Page title="Student" back="/students"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!s) return <Page title="Student" back="/students"><Spinner /></Page>;

  const a = s.attendance;
  const percent = a.days ? Math.round((1000 * (a.present + a.late + a.halfDay * 0.5)) / a.days) / 10 : null;
  const header = (
    <div className="card card-pad row gap-16" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <Avatar size="lg" name={fullName(s)} />
      <div className="grow">
        <h2 style={{ fontSize: 20 }}>{fullName(s)}</h2>
        <div className="muted small mt-4">{s.className}-{s.sectionName} · Roll {s.rollNo ?? '—'} · <span className="mono">{s.admissionNo}</span></div>
        <div className="row-wrap mt-8">
          <Badge tone={s.status === 'active' ? 'ok' : ''}>{s.status}</Badge>
          <Badge tone={percent !== null && percent < 75 ? 'bad' : 'info'}>Attendance {pct(percent)}</Badge>
          {can('fees.read') && (s.duePaise > 0 ? <Badge tone="bad">{inr(s.duePaise)} due</Badge> : <Badge tone="ok">No dues</Badge>)}
        </div>
      </div>
      {can('students.write') && <Button icon={<Pencil />} onClick={() => setEditing(true)}>Edit</Button>}
    </div>
  );

  return (
    <Page title={mobile ? fullName(s) : 'Student profile'} back="/students" crumbs={<><Link to="/students">Students</Link> / {fullName(s)}</>}>
      <div className="stack">
        {header}
        <Tabs value={tab} onChange={setTab} items={[{ value: 'overview', label: 'Overview' }, { value: 'attendance', label: 'Attendance' }, ...(can('fees.read') ? [{ value: 'fees' as const, label: 'Fees' }] : [])]} />
        {tab === 'overview' && (
          <div className="grid grid-2">
            <Card title="Details">
              <dl className="col gap-12" style={{ margin: 0 }}>
                {[
                  ['Gender', s.gender === 'M' ? 'Male' : s.gender === 'F' ? 'Female' : 'Other'], ['Date of birth', fmtDate(s.dob)],
                  ['Blood group', s.bloodGroup ?? '—'], ['Category', s.category ?? '—'], ['APAAR ID', s.apaarId ?? '—'], ['PEN', s.pen ?? '—'], ['Admitted on', fmtDate(s.admittedOn)], ['Address', s.address ?? '—'],
                ].map(([k, v]) => <div key={k} className="row between gap-16"><dt className="muted small">{k}</dt><dd className="right" style={{ margin: 0 }}>{v}</dd></div>)}
              </dl>
            </Card>
            <Guardians student={s} />
            {can('students.write') && <Certificates student={s} />}
            <StudentNotes studentId={s.id} />
            <Card title="This academic year">
              <div className="grid grid-4" style={{ gap: 10 }}>
                {[['Present', a.present, 'ok'], ['Absent', a.absent, 'bad'], ['Late', a.late, 'warn'], ['Half day', a.halfDay, 'info']].map(([k, v, t]) => (
                  <div key={k as string} className="center"><div className="bold num" style={{ fontSize: 22, color: `var(--${t})` }}>{v as number}</div><div className="tiny muted">{k}</div></div>
                ))}
              </div>
              <div className="small muted mt-12">{a.days} school days marked · {pct(percent)} attendance</div>
            </Card>
            {can('fees.read') && (
              <Card title="Fees" actions={<Button size="sm" variant="ghost" onClick={() => setTab('fees')}>All invoices</Button>}>
                <div className="row between"><span className="muted">Outstanding</span><span className="bold num" style={{ fontSize: 20, color: s.duePaise ? 'var(--bad)' : 'var(--ok)' }}>{inr(s.duePaise)}</span></div>
                <div className="small muted mt-8">{s.invoices.filter((i: any) => i.status === 'paid').length} of {s.invoices.length} invoices paid</div>
                {can('reports.read') && <div className="mt-8"><Link to={`/accounts?tab=statement&studentId=${s.id}`}>Fee statement</Link></div>}
              </Card>
            )}
          </div>
        )}
        {tab === 'attendance' && <StudentAttendance id={s.id} />}
        {tab === 'fees' && <StudentFees studentId={s.id} />}
        {tab === 'fees' && (
          <Card pad={false}>
            {s.invoices.length === 0 ? <Empty title="No invoices yet" /> : mobile ? (
              <div>{s.invoices.map((i: any) => (
                <Link key={i.id} to={`/fees/invoices/${i.id}`} className="m-item">
                  <div className="grow"><div className="t">{i.periodLabel}</div><div className="s">{i.number} · due {fmtDate(i.dueDate, 'short')}</div></div>
                  <div className="right"><div className="bold num">{inr(i.totalPaise)}</div><Badge tone={INVOICE_TONE[i.status]}>{i.status}</Badge></div>
                </Link>
              ))}</div>
            ) : (
              <table className="table">
                <thead><tr><th>Invoice</th><th>Period</th><th>Due</th><th>Status</th><th className="t-right">Total</th><th className="t-right">Paid</th></tr></thead>
                <tbody>{s.invoices.map((i: any) => (
                  <tr key={i.id} className="clickable" onClick={() => navigate(`/fees/invoices/${i.id}`)}>
                    <td className="mono"><Link to={`/fees/invoices/${i.id}`} onClick={(e) => e.stopPropagation()}>{i.number}</Link></td><td>{i.periodLabel}</td><td>{fmtDate(i.dueDate)}</td>
                    <td><Badge tone={INVOICE_TONE[i.status]}>{i.status}</Badge></td><td className="t-right num">{inr(i.totalPaise)}</td><td className="t-right num">{inr(i.paidPaise)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Card>
        )}
      </div>
      {editing && <StudentForm open student={s} onClose={() => setEditing(false)} />}
    </Page>
  );
}

function StudentAttendance({ id }: { id: string }) {
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const q = useApi<any>(['student-att', id, month], `/attendance/students/${id}`, { month }, { keep: true });
  if (!q.data) return q.error ? <ErrorState error={q.error} /> : <Spinner />;
  const ms = q.data.monthSummary;
  return (
    <div className="grid grid-2">
      <Card><MonthCalendar month={month} days={q.data.days} holidays={q.data.holidays} onMonth={setMonth} /></Card>
      <Card title="Summary">
        <div className="col gap-12">
          <div className="row between"><span className="muted">This month</span><span className="bold">{pct(ms.percent)} · {ms.present + ms.late} / {ms.days} days</span></div>
          <div className="row between"><span className="muted">Academic year</span><span className="bold">{pct(q.data.yearSummary.percent)} · {q.data.yearSummary.days} days marked</span></div>
          <div className="row between"><span className="muted">Absences this month</span><span className="bold" style={{ color: ms.absent ? 'var(--bad)' : undefined }}>{ms.absent}</span></div>
          {q.data.days.filter((d: any) => d.remark).slice(-5).map((d: any) => (
            <div key={d.date} className="small"><span className="muted">{fmtDate(d.date, 'short')}:</span> {d.remark}</div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Guardians({ student }: { student: any }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [g, setG] = useState({ name: '', phone: '', relation: 'Mother', email: '' });
  const [busy, setBusy] = useState(false);
  const refresh = (data: any) => qc.setQueryData(['student', student.id], data);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { refresh(await api(`/students/${student.id}/guardians`, { body: { ...g, email: g.email || undefined } })); toast.ok('Guardian added — they can now sign in with this mobile number'); setAdding(false); setG({ name: '', phone: '', relation: 'Mother', email: '' }); }
    catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const remove = async (gid: string, name: string) => {
    if (!(await confirm.ask({ title: 'Remove guardian?', body: `${name} will no longer see ${student.firstName} in the parent app.`, confirm: 'Remove', danger: true }))) return;
    try { refresh(await api(`/students/${student.id}/guardians/${gid}`, { method: 'DELETE' })); toast.ok('Guardian removed'); } catch (err) { toast.error(err); }
  };

  return (
    <Card title="Parents / guardians" actions={can('students.write') && <Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Add</Button>} pad={false}>
      {student.guardians.length === 0 ? <Empty icon={<UserRound />} title="No guardian linked">Add a parent so they can use the parent app.</Empty> : (
        <div>{student.guardians.map((x: any) => (
          <div key={x.id} className="m-item" style={{ cursor: 'default' }}>
            <Avatar name={x.name} />
            <div className="grow">
              <div className="t">{x.name} {x.isPrimary && <Badge tone="brand">Primary</Badge>}</div>
              <div className="s">{[x.relation, x.phone, x.lastLoginAt ? `active ${timeAgo(x.lastLoginAt)}` : 'never signed in'].filter(Boolean).join(' · ')}</div>
            </div>
            {x.phone && <a className="btn btn-ghost btn-icon btn-sm" href={`tel:${x.phone}`} aria-label={`Call ${x.name}`}><Phone /></a>}
            {can('students.write') && <Button variant="ghost" size="sm" iconOnly aria-label={`Remove ${x.name}`} icon={<Trash2 />} onClick={() => remove(x.id, x.name)} />}
          </div>
        ))}</div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add guardian" footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" type="submit" form="guardian-form" loading={busy}>Add guardian</Button></>}>
        <form id="guardian-form" onSubmit={add} className="form-grid">
          <Field label="Name" htmlFor="ga-name"><Input id="ga-name" required value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
          <Field label="Mobile" htmlFor="ga-phone"><Input id="ga-phone" required inputMode="tel" value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} /></Field>
          <Field label="Relation" htmlFor="ga-rel"><Select id="ga-rel" value={g.relation} onChange={(e) => setG({ ...g, relation: e.target.value })}><option>Father</option><option>Mother</option><option>Guardian</option></Select></Field>
          <Field label="Email (optional)" htmlFor="ga-email"><Input id="ga-email" type="email" value={g.email} onChange={(e) => setG({ ...g, email: e.target.value })} /></Field>
        </form>
      </Modal>
      {confirm.dialog}
    </Card>
  );
}
