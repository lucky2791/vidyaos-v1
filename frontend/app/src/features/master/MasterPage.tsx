import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Circle, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Card, Empty, ErrorState, Field, Input, Modal, SkeletonList, Tabs, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { useClasses } from '../shared';
import { useRefresh } from '../kit';
import type { Subject } from './SubjectField';

interface Checklist {
  year: string | null; classes: number; sections: number; sectionsWithoutTeacher: number; subjects: number; staff: number; students: number;
  periods: number; timetable: number; feeHeads: number; feeAmounts: number; holidays: number; logo: boolean;
}
type Tab = 'setup' | 'subjects';

export default function MasterPage() {
  const [tab, setTab] = useState<Tab>('setup');
  return (
    <Page title="Master entry" sub="Everything the school sets up once">
      <div className="col gap-12">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'setup', label: 'Setup checklist' }, { value: 'subjects', label: 'Subjects' }]} />
        {tab === 'setup' ? <Setup onSubjects={() => setTab('subjects')} /> : <Subjects />}
      </div>
    </Page>
  );
}

function Setup({ onSubjects }: { onSubjects: () => void }) {
  const { can } = useAuth();
  const q = useApi<Checklist>(['subjects', 'checklist'], '/setup/checklist', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={8} />;
  const c = q.data;
  const rows: { label: string; done: boolean; note: string; to: string | null; show?: boolean }[] = [
    { label: 'Academic year', done: !!c.year, note: c.year ? `Current: ${c.year}` : 'No current year', to: '/academics?tab=years' },
    { label: 'Classes and sections', done: c.sections > 0, note: `${c.classes} classes, ${c.sections} sections`, to: '/academics' },
    { label: 'Class teachers', done: c.sections > 0 && c.sectionsWithoutTeacher === 0, note: c.sectionsWithoutTeacher ? `${c.sectionsWithoutTeacher} sections have none` : 'All sections have one', to: '/academics' },
    { label: 'Subjects', done: c.subjects > 0, note: `${c.subjects} subjects`, to: null },
    { label: 'Teachers and staff', done: c.staff > 1, note: `${c.staff} people`, to: '/staff', show: can('users.read') },
    { label: 'Students', done: c.students > 0, note: `${c.students} students`, to: '/students', show: can('students.read') },
    { label: 'Bell timings', done: c.periods > 0, note: `${c.periods} periods a day`, to: '/timetable' },
    { label: 'Timetable', done: c.timetable > 0, note: c.timetable ? `${c.timetable} periods filled` : 'Nothing filled', to: '/timetable' },
    { label: 'Fees', done: c.feeHeads > 0 && c.feeAmounts > 0, note: `${c.feeHeads} fee heads, ${c.feeAmounts} class amounts`, to: '/fees/structure', show: can('fees.read') },
    { label: 'Holidays', done: c.holidays > 0, note: `${c.holidays} holidays`, to: '/academics?tab=holidays' },
    { label: 'School logo', done: c.logo, note: c.logo ? 'Added' : 'Not added', to: '/settings', show: can('settings.read') },
  ];
  const shown = rows.filter((r) => r.show !== false);
  const done = shown.filter((r) => r.done).length;
  return (
    <Card title={`${done} of ${shown.length} done`} pad={false}>
      {shown.map((r) => {
        const body = <>
          {r.done ? <CheckCircle2 style={{ color: 'var(--ok)', flex: 'none' }} aria-label="Done" /> : <Circle className="muted" style={{ flex: 'none' }} aria-label="To do" />}
          <span className="grow" style={{ minWidth: 0, textAlign: 'left' }}><span className="t" style={{ display: 'block' }}>{r.label}</span><span className="s">{r.note}</span></span>
          <ChevronRight className="chev" />
        </>;
        return r.to ? <Link key={r.label} to={r.to} className="m-item">{body}</Link> : <button key={r.label} type="button" className="m-item" onClick={onSubjects}>{body}</button>;
      })}
    </Card>
  );
}

export function Subjects() {
  const { can } = useAuth();
  const write = can('academics.write');
  const toast = useToast();
  const refresh = useRefresh('subjects');
  const { ask, dialog } = useConfirm();
  const { data: classes = [] } = useClasses();
  const q = useApi<Subject[]>(['subjects'], '/subjects', undefined, { staleTime: 0 });
  const [editing, setEditing] = useState<Subject | 'new' | null>(null);
  const [busy, setBusy] = useState(false);

  const collect = async () => {
    setBusy(true);
    try { const r = await api<{ added: number }>('/subjects/collect', { method: 'POST' }); toast.ok(r.added ? `${r.added} subjects added` : 'All of them are already here'); }
    catch (e) { toast.error(e); } finally { setBusy(false); refresh(); }
  };
  const remove = async (s: Subject) => {
    if (!(await ask({ title: `Remove ${s.name}?`, body: 'Timetable, homework and marks already entered keep the name.', confirm: 'Remove', danger: true }))) return;
    try { await api(`/subjects/${s.id}`, { method: 'DELETE' }); } catch (e) { toast.error(e); }
    refresh();
  };
  const classNames = (s: Subject) => classes.filter((c) => s.classIds.includes(c.id)).map((c) => c.name).join(', ');

  return (
    <>
      {write && (
        <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
          <Button loading={busy} onClick={collect}>Take from timetable and exams</Button>
          <Button variant="primary" icon={<Plus />} onClick={() => setEditing('new')}>Add subjects</Button>
        </div>
      )}
      <Card title="Subjects" pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={5} />
          : q.data.length === 0 ? <Empty title="No subjects yet">Add them once, then choose them in the timetable, homework and exams.</Empty>
            : q.data.map((s) => (
              <div key={s.id} className="m-item" style={{ cursor: 'default' }}>
                <div className="grow" style={{ minWidth: 0 }}><div className="t">{s.name}</div><div className="s">{classNames(s) || 'All classes'}</div></div>
                {write && <Button size="sm" variant="ghost" icon={<Pencil />} onClick={() => setEditing(s)} aria-label={`Classes of ${s.name}`}>Classes</Button>}
                {write && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Remove ${s.name}`} onClick={() => remove(s)} />}
              </div>
            ))}
      </Card>
      {editing && <SubjectForm subject={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={refresh} />}
      {dialog}
    </>
  );
}

function SubjectForm({ subject, onClose, onDone }: { subject: Subject | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data: classes = [] } = useClasses();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string[]>(subject?.classIds ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const all = classes.length > 0 && chosen.length === classes.length;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    const names = [...new Set(text.split(',').map((s) => s.trim()).filter(Boolean))];
    if (!subject && !names.length) return setErr('Write at least one subject.');
    setBusy(true);
    try {
      if (subject) await api(`/subjects/${subject.id}`, { method: 'PUT', body: { classIds: chosen } });
      else await api('/subjects', { body: { names, classIds: chosen } });
      toast.ok('Saved');
      onDone();
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };

  return (
    <Modal open wide onClose={onClose} title={subject ? subject.name : 'Add subjects'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="subject-form" loading={busy}>Save</Button></>}>
      <form id="subject-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        {!subject && <Field label="Subjects (comma separated)" htmlFor="sm-names"><Input id="sm-names" value={text} onChange={(e) => setText(e.target.value)} placeholder="English, Hindi, Mathematics" /></Field>}
        <Field label="Which classes study it" hint="Choose none if every class does.">
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="chip" aria-pressed={all} onClick={() => setChosen(all ? [] : classes.map((c) => c.id))}>All classes</button>
            {classes.map((c) => <button key={c.id} type="button" className="chip" aria-pressed={chosen.includes(c.id)} onClick={() => setChosen((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}>{c.name}</button>)}
          </div>
        </Field>
      </form>
    </Modal>
  );
}
