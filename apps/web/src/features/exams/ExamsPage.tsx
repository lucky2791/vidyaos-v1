import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, GraduationCap, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Exam { id: string; name: string; status: 'draft' | 'published'; papers: number }
interface Band { grade: string; minPercent: number }
interface Grading { mode: 'cbse' | 'custom' | 'marks'; bands: Band[]; passPercent: number }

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
  const [mode, setMode] = useState(initial.mode);
  const [passPercent, setPass] = useState(String(initial.passPercent));
  const [bands, setBands] = useState(initial.bands.map((b) => ({ grade: b.grade, min: String(b.minPercent) })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const patch = (i: number, p: Partial<{ grade: string; min: string }>) => setBands((b) => b.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/grading', { method: 'PUT', body: { mode, passPercent: Number(passPercent), bands: mode === 'custom' ? bands.map((b) => ({ grade: b.grade, minPercent: Number(b.min) })) : [] } });
      toast.ok('Grading saved');
      void qc.invalidateQueries({ queryKey: ['exams'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Grading"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="grading-form" loading={busy}>Save</Button></>}>
      <form id="grading-form" className="col gap-12" onSubmit={save}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Grading system" htmlFor="g-mode">
          <Select id="g-mode" value={mode} onChange={(e) => setMode(e.target.value as Grading['mode'])}>
            <option value="cbse">CBSE grades (A1 to E)</option>
            <option value="custom">Custom grade table</option>
            <option value="marks">Marks and percentage only</option>
          </Select>
        </Field>
        <Field label="Pass percentage (each subject)" htmlFor="g-pass"><Input id="g-pass" type="number" min={0} max={100} value={passPercent} onChange={(e) => setPass(e.target.value)} required /></Field>
        {mode === 'custom' && (
          <>
            <div className="small muted">Each grade starts at the given percentage and runs up to the next one. The lowest must start at 0.</div>
            {bands.map((b, i) => (
              <div key={i} className="row" style={{ gap: 8 }}>
                <Input aria-label={`Grade ${i + 1} name`} placeholder="Grade" value={b.grade} onChange={(e) => patch(i, { grade: e.target.value })} required maxLength={12} />
                <Input aria-label={`Grade ${i + 1} from percentage`} type="number" min={0} max={100} placeholder="From %" value={b.min} onChange={(e) => patch(i, { min: e.target.value })} required />
                <Button variant="ghost" iconOnly aria-label={`Remove grade ${i + 1}`} icon={<Trash2 />} onClick={() => setBands((x) => x.filter((_, k) => k !== i))} />
              </div>
            ))}
            {bands.length < 20 && <Button icon={<Plus />} onClick={() => setBands((x) => [...x, { grade: '', min: x.length ? '' : '0' }])}>Add grade</Button>}
          </>
        )}
        <Alert tone="info">Results already published keep the grades they were published with.</Alert>
      </form>
    </Modal>
  );
}
