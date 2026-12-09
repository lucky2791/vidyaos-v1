import { useState, type FormEvent } from 'react';
import { CalendarPlus, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useSearchState } from '@/lib/hooks';
import { fmtDate, gradeLabel } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, Tabs, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { Subjects } from '../master/MasterPage';
import { useClasses, type ClassLite, type SectionLite } from '../shared';

export default function AcademicsPage() {
  const [f, setF] = useSearchState({ tab: 'classes' });
  return (
    <Page title="Classes & calendar" sub="Classes, sections, class teachers, subjects, holidays and academic years">
      <div className="stack">
        <Tabs value={f.tab as any} onChange={(v) => setF({ tab: v })} items={[{ value: 'classes', label: 'Classes & sections' }, { value: 'subjects', label: 'Subjects' }, { value: 'holidays', label: 'Holidays' }, { value: 'years', label: 'Academic years' }]} />
        {f.tab === 'holidays' ? <Holidays /> : f.tab === 'years' ? <Years /> : f.tab === 'subjects' ? <Subjects /> : <Classes />}
      </div>
    </Page>
  );
}

function useSaver() {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string, keys: string[][], done?: () => void) => {
    setBusy(true); setErr(null);
    try { await fn(); toast.ok(ok); keys.forEach((k) => void qc.invalidateQueries({ queryKey: k })); done?.(); }
    catch (e) { setErr(errorMessage(e)); toast.error(e); } finally { setBusy(false); }
  };
  return { busy, err, run };
}

function Classes() {
  const { can } = useAuth();
  const q = useClasses();
  // Only people who may list staff can pick a class teacher; others would get a 403.
  const teachers = useApi<any>(['users', 'all-staff'], '/users', { pageSize: 200, status: 'active' }, { enabled: can('users.read') });
  const confirm = useConfirm();
  const s = useSaver();
  const [cls, setCls] = useState<Partial<ClassLite> | null>(null);
  const [sec, setSec] = useState<{ classId: string; section: Partial<SectionLite> } | null>(null);
  const write = can('academics.write');
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;

  const delClass = async (c: ClassLite) => {
    if (await confirm.ask({ title: `Delete ${c.name}?`, body: 'Only classes without students can be deleted.', confirm: 'Delete', danger: true }))
      void s.run(() => api(`/classes/${c.id}`, { method: 'DELETE' }), `${c.name} deleted`, [['classes']]);
  };
  const delSection = async (c: ClassLite, x: SectionLite) => {
    if (await confirm.ask({ title: `Delete section ${c.name}-${x.name}?`, body: 'Only empty sections can be deleted.', confirm: 'Delete', danger: true }))
      void s.run(() => api(`/sections/${x.id}`, { method: 'DELETE' }), 'Section deleted', [['classes']]);
  };

  return (
    <>
      {write && <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" icon={<Plus />} onClick={() => setCls({ sections: [] })}>Add class</Button></div>}
      <div className="grid grid-3">
        {q.data.map((c) => (
          <div key={c.id} className="card">
            <div className="card-h"><h2>{c.name}</h2>{write && <div className="row" style={{ gap: 2 }}><Button size="sm" variant="ghost" iconOnly aria-label={`Rename ${c.name}`} icon={<Pencil />} onClick={() => setCls(c)} /><Button size="sm" variant="ghost" iconOnly aria-label={`Delete ${c.name}`} icon={<Trash2 />} onClick={() => delClass(c)} /></div>}</div>
            <div>
              {c.sections.map((x) => (
                <div key={x.id} className="m-item" style={{ minHeight: 54, cursor: write ? 'pointer' : 'default' }} onClick={() => write && setSec({ classId: c.id, section: x })}>
                  <span className="m-icon" style={{ width: 34, height: 34, fontWeight: 750 }}>{x.name}</span>
                  <div className="grow"><div className="bold small">{x.classTeacherName ?? <span className="muted">No class teacher</span>}</div><div className="tiny muted">{x.students}/{x.capacity} students{x.room ? ` · Room ${x.room}` : ''}</div></div>
                  {write && x.students === 0 && <Button size="sm" variant="ghost" iconOnly aria-label="Delete section" icon={<Trash2 />} onClick={(e) => { e.stopPropagation(); void delSection(c, x); }} />}
                </div>
              ))}
              {write && <div style={{ padding: 10 }}><Button size="sm" variant="soft" icon={<Plus />} onClick={() => setSec({ classId: c.id, section: { capacity: 40 } })}>Add section</Button></div>}
            </div>
          </div>
        ))}
      </div>
      {cls && <ClassForm value={cls} onClose={() => setCls(null)} />}
      {sec && <SectionForm classId={sec.classId} value={sec.section} teachers={teachers.data?.items ?? []} onClose={() => setSec(null)} />}
      {confirm.dialog}
    </>
  );
}

function ClassForm({ value, onClose }: { value: Partial<ClassLite>; onClose: () => void }) {
  const s = useSaver();
  const editing = !!value.id;
  const [name, setName] = useState(value.name ?? '');
  const [grade, setGrade] = useState(String(value.grade ?? 1));
  const [sections, setSections] = useState('A, B');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = editing ? { name, grade: Number(grade) } : { name, grade: Number(grade), sections: sections.split(',').map((x) => x.trim()).filter(Boolean) };
    void s.run(() => api(editing ? `/classes/${value.id}` : '/classes', { method: editing ? 'PUT' : 'POST', body }), editing ? 'Class updated' : `${name} added`, [['classes']], onClose);
  };
  return (
    <Modal open onClose={onClose} title={editing ? 'Edit class' : 'Add class'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="class-form" loading={s.busy}>Save</Button></>}>
      <form id="class-form" className="form-grid" onSubmit={submit}>
        {s.err && <div className="full"><Alert tone="bad">{s.err}</Alert></div>}
        <Field label="Name" htmlFor="cl-name"><Input id="cl-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Class 11 Science" /></Field>
        <Field label="Grade level" htmlFor="cl-grade"><Select id="cl-grade" value={grade} onChange={(e) => setGrade(e.target.value)}>{Array.from({ length: 15 }, (_, i) => i - 2).map((g) => <option key={g} value={g}>{gradeLabel(g)}</option>)}</Select></Field>
        {!editing && <Field label="Sections" className="full" hint="Comma separated" htmlFor="cl-secs"><Input id="cl-secs" value={sections} onChange={(e) => setSections(e.target.value)} /></Field>}
      </form>
    </Modal>
  );
}

function SectionForm({ classId, value, teachers, onClose }: { classId: string; value: Partial<SectionLite>; teachers: any[]; onClose: () => void }) {
  const s = useSaver();
  const editing = !!value.id;
  const [f, setF] = useState({ name: value.name ?? '', room: value.room ?? '', capacity: String(value.capacity ?? 40), classTeacherId: value.classTeacherId ?? '' });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = { name: f.name, room: f.room || undefined, capacity: Number(f.capacity), classTeacherId: f.classTeacherId || null };
    void s.run(() => api(editing ? `/sections/${value.id}` : `/classes/${classId}/sections`, { method: editing ? 'PUT' : 'POST', body }), 'Section saved', [['classes'], ['users']], onClose);
  };
  return (
    <Modal open onClose={onClose} title={editing ? `Section ${value.name}` : 'Add section'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="sec-form" loading={s.busy}>Save</Button></>}>
      <form id="sec-form" className="form-grid" onSubmit={submit}>
        {s.err && <div className="full"><Alert tone="bad">{s.err}</Alert></div>}
        <Field label="Section" htmlFor="se-name"><Input id="se-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={10} /></Field>
        <Field label="Room" htmlFor="se-room"><Input id="se-room" value={f.room} onChange={(e) => setF({ ...f, room: e.target.value })} /></Field>
        <Field label="Capacity" htmlFor="se-cap"><Input id="se-cap" inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
        <Field label="Class teacher" hint="Marks attendance for this section" htmlFor="se-teacher">
          <Select id="se-teacher" value={f.classTeacherId} onChange={(e) => setF({ ...f, classTeacherId: e.target.value })}><option value="">— None —</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.roleName})</option>)}</Select>
        </Field>
      </form>
    </Modal>
  );
}

function Holidays() {
  const { can } = useAuth();
  const q = useApi<any[]>(['holidays'], '/holidays');
  const s = useSaver();
  const [f, setF] = useState({ date: '', name: '' });
  const add = (e: FormEvent) => { e.preventDefault(); void s.run(() => api('/holidays', { body: f }), 'Holiday added', [['holidays'], ['attendance-sections']], () => setF({ date: '', name: '' })); };
  return (
    <div className="grid grid-3">
      <Card className="span-2" title="School holidays" pad={false}>
        {!q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty title="No holidays added" /> : (
          <table className="table"><tbody>{q.data.map((h) => (
            <tr key={h.id}><td className="nowrap">{fmtDate(h.date, 'long')}</td><td className="bold">{h.name}</td>
              <td className="t-right">{can('academics.write') && <Button size="sm" variant="ghost" iconOnly aria-label={`Remove ${h.name}`} icon={<Trash2 />} onClick={() => s.run(() => api(`/holidays/${h.id}`, { method: 'DELETE' }), 'Holiday removed', [['holidays']])} />}</td></tr>
          ))}</tbody></table>
        )}
      </Card>
      {can('academics.write') && (
        <Card title="Add holiday">
          <form className="col gap-12" onSubmit={add}>
            <Field label="Date" htmlFor="h-date"><Input id="h-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
            <Field label="Occasion" htmlFor="h-name"><Input id="h-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required placeholder="Holi" /></Field>
            <Button type="submit" variant="primary" icon={<CalendarPlus />} loading={s.busy}>Add holiday</Button>
            <div className="small muted">Attendance is not taken on holidays, and they are shown on parents' calendars.</div>
          </form>
        </Card>
      )}
    </div>
  );
}

function Years() {
  const { can } = useAuth();
  const q = useApi<any[]>(['years'], '/academic-years');
  const s = useSaver();
  const [f, setF] = useState({ name: '', startsOn: '', endsOn: '' });
  return (
    <div className="grid grid-3">
      <Card className="span-2" title="Academic years" pad={false}>
        {!q.data ? <SkeletonList /> : (
          <table className="table"><tbody>{q.data.map((y) => (
            <tr key={y.id}><td className="bold">{y.name}</td><td>{fmtDate(y.startsOn)} – {fmtDate(y.endsOn)}</td>
              <td className="t-right">{y.isCurrent ? <Badge tone="ok">Current</Badge> : can('academics.write') && <Button size="sm" icon={<Star />} onClick={() => s.run(() => api(`/academic-years/${y.id}/make-current`, { method: 'POST' }), `${y.name} is now current`, [['years'], ['fee-structure']])}>Make current</Button>}</td></tr>
          ))}</tbody></table>
        )}
      </Card>
      {can('academics.write') && (
        <Card title="Add academic year">
          <form className="col gap-12" onSubmit={(e) => { e.preventDefault(); void s.run(() => api('/academic-years', { body: f }), 'Academic year added', [['years']], () => setF({ name: '', startsOn: '', endsOn: '' })); }}>
            <Field label="Name" htmlFor="y-name"><Input id="y-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required placeholder="2027-28" /></Field>
            <Field label="Starts" htmlFor="y-start"><Input id="y-start" type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} required /></Field>
            <Field label="Ends" htmlFor="y-end"><Input id="y-end" type="date" value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} required /></Field>
            {s.err && <Alert tone="bad">{s.err}</Alert>}
            <Button type="submit" variant="primary" icon={<Plus />} loading={s.busy}>Add year</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
