import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Clock, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { Alert, Button, Card, Empty, ErrorState, Field, Input, Modal, Segmented, Select, SkeletonList, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { SectionSelect, useClasses } from '../shared';
import { ChildSwitcher, useChild } from '../parent/common';
import Substitutes from './Substitutes';
import { SubjectField } from '../master/SubjectField';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const todayDay = () => Math.min(6, Math.max(1, new Date().getDay() || 1)); // Sunday shows Monday

interface Period { id: string; number: number; label: string; startsAt: string; endsAt: string; isBreak: boolean }
interface Entry { id: string; day: number; periodId: string; subject: string; teacherId?: string | null; teacherName?: string | null; sectionLabel?: string; room?: string | null }
interface Week { periods: Period[]; entries: Entry[] }
type Slot = { day: number; period: Period; entry?: Entry };

const detailOf = (e: Entry) => e.teacherName ?? [e.sectionLabel, e.room].filter(Boolean).join(' · ');

/** Desktop: days × periods table. Mobile: one day at a time. Tapping a slot edits it when `onEdit` is given. */
function WeekView({ week, onEdit }: { week: Week; onEdit?: (s: Slot) => void }) {
  const mobile = useIsMobile();
  const [day, setDay] = useState(String(todayDay()));
  const at = (d: number, p: string) => week.entries.find((e) => e.day === d && e.periodId === p);

  if (mobile) {
    const d = Number(day);
    return (
      <div className="col gap-12">
        <Segmented value={day} onChange={setDay} items={DAYS.map((label, i) => ({ value: String(i + 1), label }))} ariaLabel="Day" />
        <div className="m-list">
          {week.periods.map((p) => {
            const e = at(d, p.id);
            const body = (
              <>
                <span className="m-icon">{p.isBreak ? <Clock /> : <CalendarClock />}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="t ellipsis" style={{ display: 'block' }}>{p.isBreak ? p.label : e?.subject ?? 'Free period'}</span>
                  <span className="s ellipsis" style={{ display: 'block' }}>{p.startsAt}–{p.endsAt}{e && detailOf(e) ? ` · ${detailOf(e)}` : ''}</span>
                </span>
              </>
            );
            return onEdit && !p.isBreak
              ? <button key={p.id} className="m-item" onClick={() => onEdit({ day: d, period: p, entry: e })}>{body}</button>
              : <div key={p.id} className="m-item" style={{ cursor: 'default' }}>{body}</div>;
          })}
        </div>
      </div>
    );
  }

  return (
    <Card pad={false}>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Period</th>{DAYS.map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>
            {week.periods.map((p) => (
              <tr key={p.id}>
                <td className="nowrap"><div className="bold">{p.label}</div><div className="tiny muted num">{p.startsAt}–{p.endsAt}</div></td>
                {p.isBreak ? <td colSpan={6} className="center muted small">{p.label}</td> : DAYS.map((name, i) => {
                  const e = at(i + 1, p.id);
                  const body = e
                    ? <><div className="bold small">{e.subject}</div><div className="tiny muted">{detailOf(e)}</div></>
                    : <span className="muted small">—</span>;
                  return (
                    <td key={name}>
                      {onEdit
                        ? <button type="button" className="btn btn-ghost" style={{ height: 'auto', width: '100%', display: 'block', textAlign: 'left', padding: '4px 6px' }} aria-label={`Edit ${name} ${p.label}`} onClick={() => onEdit({ day: i + 1, period: p, entry: e })}>{body}</button>
                        : body}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function TimetablePage() {
  const { isParent } = useAuth();
  return isParent ? <ParentTimetable /> : <StaffTimetable />;
}

function ParentTimetable() {
  const { kids, child, select } = useChild();
  const q = useApi<Week>(['timetable', 'child', child?.id], child ? `/parent/children/${child.id}/timetable` : null);
  return (
    <Page title="Timetable" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.entries.length === 0 ? <Empty icon={<CalendarClock />} title="No timetable yet">The school has not published it for this class.</Empty>
          : <WeekView week={q.data} />}
      </div>
    </Page>
  );
}

function StaffTimetable() {
  const { can, me } = useAuth();
  const manage = can('timetable.manage');
  const [view, setView] = useState<'mine' | 'class'>(manage ? 'class' : 'mine');
  const [picked, setPicked] = useState('');
  const classes = useClasses();
  const all = (classes.data ?? []).flatMap((c) => c.sections);
  // Default to the teacher's own class, otherwise the first section.
  const sectionId = picked || all.find((s) => s.classTeacherId === me?.user.id)?.id || all[0]?.id || '';
  const path = view === 'mine' ? '/timetable/mine' : sectionId ? `/timetable/sections/${sectionId}` : null;
  const q = useApi<Week>(['timetable', view, view === 'mine' ? '' : sectionId], path);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [editingPeriods, setEditingPeriods] = useState(false);
  const [covering, setCovering] = useState(false);
  const periodsButton = manage && <div className="row"><Button onClick={() => setCovering(true)}>Substitutes</Button><Button icon={<Clock />} onClick={() => setEditingPeriods(true)}>Bell timings</Button></div>;

  return (
    <Page title="Timetable" sub={view === 'mine' ? 'My teaching week' : 'Class week'} actions={periodsButton}>
      <div className="col gap-12">
        <div className="row-wrap">
          <Segmented value={view} onChange={setView} items={[{ value: 'mine', label: 'My week' }, { value: 'class', label: 'By class' }]} ariaLabel="View" />
          {view === 'class' && <div style={{ minWidth: 180 }}><SectionSelect value={sectionId} onChange={setPicked} all={false} /></div>}
        </div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.periods.length === 0 ? <Empty icon={<CalendarClock />} title="No bell timings yet" action={periodsButton || undefined}>Add the school periods first, then fill each class week.</Empty>
          : view === 'mine' && q.data.entries.length === 0 ? <Empty icon={<CalendarClock />} title="No periods assigned">You have no periods in the timetable yet.</Empty>
          : <WeekView key={view} week={q.data} onEdit={manage && view === 'class' ? setSlot : undefined} />}
      </div>
      {slot && <SlotForm sectionId={sectionId} slot={slot} onClose={() => setSlot(null)} />}
      {editingPeriods && <PeriodsForm onClose={() => setEditingPeriods(false)} />}
      {covering && <Substitutes onClose={() => setCovering(false)} />}
    </Page>
  );
}

function SlotForm({ sectionId, slot, onClose }: { sectionId: string; slot: Slot; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const teachers = useApi<{ id: string; name: string }[]>(['timetable', 'teachers'], '/timetable/teachers');
  const classId = useClasses().data?.find((c) => c.sections.some((s) => s.id === sectionId))?.id;
  const [subject, setSubject] = useState(slot.entry?.subject ?? '');
  const [teacherId, setTeacherId] = useState(slot.entry?.teacherId ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (nextSubject: string) => {
    setBusy(true); setErr(null);
    try {
      await api(`/timetable/sections/${sectionId}/slots`, { method: 'PUT', body: { day: slot.day, periodId: slot.period.id, subject: nextSubject, teacherId: teacherId || null } });
      toast.ok(nextSubject ? 'Timetable updated' : 'Period cleared');
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`${DAYS[slot.day - 1]} · ${slot.period.label}`}
      footer={<>{slot.entry && <Button variant="danger" disabled={busy} onClick={() => save('')}>Clear</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="slot-form" loading={busy}>Save</Button></>}>
      <form id="slot-form" className="col gap-12" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(subject.trim()); }}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Subject" htmlFor="s-sub"><SubjectField id="s-sub" classId={classId} value={subject} onChange={setSubject} placeholder="e.g. Mathematics" /></Field>
        <Field label="Teacher" htmlFor="s-t">
          <Select id="s-t" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">Not assigned</option>
            {(teachers.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

type Draft = { label: string; startsAt: string; endsAt: string; isBreak: boolean };

function PeriodsForm({ onClose }: { onClose: () => void }) {
  const current = useApi<Period[]>(['timetable', 'periods'], '/timetable/periods', undefined, { staleTime: 0 });
  return current.data && !current.isFetching
    ? <PeriodsEditor initial={current.data.map(({ label, startsAt, endsAt, isBreak }) => ({ label, startsAt, endsAt, isBreak }))} onClose={onClose} />
    : <Modal open onClose={onClose} title="Bell timings">{current.error ? <ErrorState error={current.error} onRetry={() => current.refetch()} /> : <SkeletonList rows={4} />}</Modal>;
}

function PeriodsEditor({ initial, onClose }: { initial: Draft[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState<Draft[]>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const patch = (i: number, p: Partial<Draft>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/timetable/periods', { method: 'PUT', body: { periods: rows } });
      toast.ok('Bell timings saved');
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} wide title="Bell timings"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="periods-form" loading={busy}>Save</Button></>}>
      <form id="periods-form" className="col gap-12" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        {rows.length < initial.length && <Alert tone="warn">Removing a period also removes its classes from every timetable.</Alert>}
        {rows.map((r, i) => (
          <div key={i} className="row-wrap" style={{ gap: 8 }}>
            <Input aria-label={`Period ${i + 1} name`} value={r.label} onChange={(e) => patch(i, { label: e.target.value })} required maxLength={30} style={{ flex: '1 1 120px', width: 'auto' }} />
            <Input aria-label={`Period ${i + 1} start`} type="time" value={r.startsAt} onChange={(e) => patch(i, { startsAt: e.target.value })} required style={{ width: 120 }} />
            <Input aria-label={`Period ${i + 1} end`} type="time" value={r.endsAt} onChange={(e) => patch(i, { endsAt: e.target.value })} required style={{ width: 120 }} />
            <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={r.isBreak} onChange={(e) => patch(i, { isBreak: e.target.checked })} />Break</label>
            {i === rows.length - 1 && <Button variant="ghost" iconOnly aria-label="Remove last period" icon={<Trash2 />} onClick={() => setRows((x) => x.slice(0, -1))} />}
          </div>
        ))}
        {rows.length < 20 && (
          <Button icon={<Plus />} onClick={() => setRows((r) => [...r, { label: `Period ${r.filter((x) => !x.isBreak).length + 1}`, startsAt: r[r.length - 1]?.endsAt ?? '08:00', endsAt: '', isBreak: false }])}>Add period</Button>
        )}
      </form>
    </Modal>
  );
}
