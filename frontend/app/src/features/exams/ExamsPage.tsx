import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, GraduationCap, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useClasses } from '../shared';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Exam { id: string; name: string; status: 'draft' | 'published'; papers: number }
interface Band { grade: string; minPercent: number }
interface Rules { mode: 'cbse' | 'custom' | 'marks'; bands: Band[]; passPercent: number }
interface Group extends Rules { name: string; fromGrade: number; toGrade: number }
interface Grading extends Rules { groups: Group[] }

/** The rules as typed in the form. */
interface Typed { mode: Rules['mode']; pass: string; bands: { grade: string; min: string }[] }
interface TypedGroup extends Typed { name: string; from: number; to: number }
const typed = (r: Rules): Typed => ({ mode: r.mode, pass: String(r.passPercent), bands: r.bands.map((b) => ({ grade: b.grade, min: String(b.minPercent) })) });
const rules = (t: Typed): Rules => ({ mode: t.mode, passPercent: Number(t.pass), bands: t.mode === 'custom' ? t.bands.map((b) => ({ grade: b.grade, minPercent: Number(b.min) })) : [] });
/** A starting table for the junior classes; the school edits it as it likes. */
const A_TO_E = [['A', '81'], ['B', '61'], ['C', '41'], ['D', '33'], ['E', '0']].map(([grade, min]) => ({ grade: grade!, min: min! }));
const STAGES: [string, number, number][] = [['Pre-primary', -5, 0], ['Class 1 to 5', 1, 5], ['Class 6 to 8', 6, 8], ['Class 9 and 10', 9, 10], ['Class 11 and 12', 11, 12]];

function RulesFields({ id, value, onChange }: { id: string; value: Typed; onChange: (v: Partial<Typed>) => void }) {
  const patch = (i: number, p: Partial<{ grade: string; min: string }>) => onChange({ bands: value.bands.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  return (
    <>
      <Field label="Grading system" htmlFor={`${id}-mode`}>
        <Select id={`${id}-mode`} value={value.mode} onChange={(e) => onChange(e.target.value === 'atoe' ? { mode: 'custom', bands: A_TO_E } : { mode: e.target.value as Rules['mode'] })}>
          <option value="cbse">CBSE grades (A1 to E)</option>
          <option value="custom">Custom grade table</option>
          <option value="atoe">Start from A to E (five grades)</option>
          <option value="marks">Marks and percentage only</option>
        </Select>
      </Field>
      <Field label="Pass percentage (each subject)" htmlFor={`${id}-pass`}><Input id={`${id}-pass`} type="number" min={0} max={100} value={value.pass} onChange={(e) => onChange({ pass: e.target.value })} required /></Field>
      {value.mode === 'custom' && (
        <>
          <div className="small muted">Each grade starts at the given percentage and runs up to the next one. The lowest must start at 0.</div>
          {value.bands.map((b, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              <Input aria-label={`Grade ${i + 1} name`} placeholder="Grade" value={b.grade} onChange={(e) => patch(i, { grade: e.target.value })} required maxLength={12} />
              <Input aria-label={`Grade ${i + 1} from percentage`} type="number" min={0} max={100} placeholder="From %" value={b.min} onChange={(e) => patch(i, { min: e.target.value })} required />
              <Button variant="ghost" iconOnly aria-label={`Remove grade ${i + 1}`} icon={<Trash2 />} onClick={() => onChange({ bands: value.bands.filter((_, k) => k !== i) })} />
            </div>
          ))}
          {value.bands.length < 20 && <Button icon={<Plus />} onClick={() => onChange({ bands: [...value.bands, { grade: '', min: value.bands.length ? '' : '0' }] })}>Add grade</Button>}
        </>
      )}
    </>
  );
}

export default function ExamsPage() {
  const { can } = useAuth();
  const manage = can('exams.manage');
  const q = useApi<Exam[]>(['exams'], '/exams', undefined, { staleTime: 0 });
  const [creating, setCreating] = useState(false);
  const [grading, setGrading] = useState(false);

  return (
    <Page title="Exams & marks" sub="Current academic year"
      actions={manage && <>
        <Button icon={<SlidersHorizontal />} onClick={() => setGrading(true)}>Grading</Button>
        <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>New exam</Button>
      </>}>
      <Card pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : !q.data ? <SkeletonList />
          : q.data.length === 0 ? <Empty icon={<GraduationCap />} title="No exams yet">{manage ? 'Create an exam, add its subjects, then teachers can enter marks.' : 'Exams created by the school appear here.'}</Empty>
          : q.data.map((e) => (
            <Link key={e.id} to={`/exams/${e.id}`} className="m-item">
              <span className="m-icon"><GraduationCap /></span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="t ellipsis" style={{ display: 'block' }}>{e.name}</span>
                <span className="s">{e.papers ? `${e.papers} subject papers` : 'No subjects yet'}</span>
              </span>
              <Badge tone={e.status === 'published' ? 'ok' : 'warn'}>{e.status}</Badge>
              <ChevronRight className="chev" />
            </Link>
          ))}
      </Card>
      {creating && <ExamForm onClose={() => setCreating(false)} />}
      {grading && <GradingForm onClose={() => setGrading(false)} />}
    </Page>
  );
}

function ExamForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const made = await api<{ id: string }>('/exams', { body: { name } });
      void qc.invalidateQueries({ queryKey: ['exams'] });
      navigate(`/exams/${made.id}`);
    } catch (e2) { setErr(errorMessage(e2)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New exam"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="exam-form" loading={busy}>Create</Button></>}>
      <form id="exam-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Exam name" htmlFor="e-name"><Input id="e-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} placeholder="e.g. Half Yearly" /></Field>
      </form>
    </Modal>
  );
}

function GradingForm({ onClose }: { onClose: () => void }) {
  const q = useApi<Grading>(['exams', 'grading'], '/grading', undefined, { staleTime: 0 });
  return q.data && !q.isFetching
    ? <GradingEditor initial={q.data} onClose={onClose} />
    : <Modal open onClose={onClose} title="Grading">{q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <SkeletonList rows={3} />}</Modal>;
}

function GradingEditor({ initial, onClose }: { initial: Grading; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: classes = [] } = useClasses();
  const [school, setSchool] = useState(() => typed(initial));
  const [groups, setGroups] = useState<TypedGroup[]>(() => (initial.groups ?? []).map((g) => ({ ...typed(g), name: g.name, from: g.fromGrade, to: g.toGrade })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const change = (i: number, p: Partial<TypedGroup>) => setGroups((all) => all.map((g, k) => (k === i ? { ...g, ...p } : g)));
  const grades = [...new Map(classes.map((c) => [c.grade, c.name])).entries()].sort((a, b) => a[0] - b[0]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/grading', { method: 'PUT', body: { ...rules(school), groups: groups.map((g) => ({ ...rules(g), name: g.name, fromGrade: g.from, toGrade: g.to })) } });
      toast.ok('Grading saved');
      void qc.invalidateQueries({ queryKey: ['exams'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  // Stages this school has classes for and that no group covers yet.
  const free = STAGES.filter(([, from, to]) => grades.some(([n]) => n >= from && n <= to) && !groups.some((g) => g.from <= to && from <= g.to));
  const add = ([name, from, to]: [string, number, number]) => {
    const inside = grades.filter(([n]) => n >= from && n <= to).map(([n]) => n);
    setGroups((all) => [...all, { ...school, name, from: inside[0]!, to: inside[inside.length - 1]! }]);
  };
  return (
    <Modal open onClose={onClose} title="Grading"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="grading-form" loading={busy}>Save</Button></>}>
      <form id="grading-form" className="col gap-12" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="bold">Whole school</div>
        <RulesFields id="g" value={school} onChange={(p) => setSchool((x) => ({ ...x, ...p }))} />
        {groups.map((g, i) => (
          <div key={i} className="col gap-12" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="row" style={{ gap: 8 }}>
              <Input aria-label={`Group ${i + 1} name`} value={g.name} maxLength={30} required onChange={(e) => change(i, { name: e.target.value })} />
              <Button variant="ghost" iconOnly aria-label={`Remove group ${g.name}`} icon={<Trash2 />} onClick={() => setGroups((all) => all.filter((_, k) => k !== i))} />
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Select aria-label={`${g.name}: from class`} value={g.from} onChange={(e) => change(i, { from: Number(e.target.value) })}>{grades.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</Select>
              <span className="small muted">to</span>
              <Select aria-label={`${g.name}: to class`} value={g.to} onChange={(e) => change(i, { to: Number(e.target.value) })}>{grades.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</Select>
            </div>
            <RulesFields id={`g${i}`} value={g} onChange={(p) => change(i, p)} />
          </div>
        ))}
        {free.length > 0 && groups.length < 8 && (
          <Field label="Different grading for some classes">
            <div className="chips" style={{ flexWrap: 'wrap' }}>
              {free.map((stage) => <button key={stage[0]} type="button" className="chip" onClick={() => add(stage)}>+ {stage[0]}</button>)}
            </div>
          </Field>
        )}
        <Alert tone="info">Results already published keep the grades they were published with.</Alert>
      </form>
    </Modal>
  );
}
