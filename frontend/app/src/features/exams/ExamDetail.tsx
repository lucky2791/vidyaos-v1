import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ClipboardList, EyeOff, FileText, Plus, Send, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Select, SkeletonList, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { useClasses } from '../shared';
import DateSheet from './DateSheet';
import { subjectsFor, useSubjects } from '../master/SubjectField';

interface Sheet { paperId: string; subject: string; maxMarks: number; parts: { name: string; max: number }[] | null; classId: string; sectionId: string; sectionLabel: string; total: number; entered: number }
interface ExamData { id: string; name: string; status: 'draft' | 'published'; sheets: Sheet[] }

export default function ExamDetail() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const manage = can('exams.manage');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [section, setSection] = useState('');
  const [dating, setDating] = useState(false);
  const q = useApi<ExamData>(['exams', id], `/exams/${id}`, undefined, { staleTime: 0 });

  if (q.error && !q.data) return <Page title="Exam" back="/exams"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!q.data) return <Page title="Exam" back="/exams"><SkeletonList rows={8} /></Page>;

  const exam = q.data;
  const draft = exam.status === 'draft';
  const sections = [...new Map(exam.sheets.map((s) => [s.sectionId, s.sectionLabel])).entries()];
  const current = sections.some(([sid]) => sid === section) ? section : sections[0]?.[0] ?? '';
  const rows = exam.sheets.filter((s) => s.sectionId === current);
  const missing = exam.sheets.reduce((n, s) => n + (s.total - s.entered), 0);

  const run = async (action: () => Promise<unknown>, done: string, after?: () => void) => {
    try {
      await action();
      toast.ok(done);
      void qc.invalidateQueries({ queryKey: ['exams'] });
      after?.();
    } catch (e) { toast.error(e); }
  };
  const publish = async () => {
    const body = `Parents will see the marks and be notified.${missing ? ` ${missing} mark entries are still blank.` : ''}`;
    if (await ask({ title: `Publish ${exam.name}?`, body, confirm: 'Publish' })) await run(() => api(`/exams/${id}/publish`, { method: 'POST' }), 'Results published');
  };
  const unpublish = async () => {
    if (await ask({ title: 'Unpublish results?', body: 'Parents will no longer see them until you publish again.', confirm: 'Unpublish', danger: true })) await run(() => api(`/exams/${id}/unpublish`, { method: 'POST' }), 'Results hidden');
  };
  const removeExam = async () => {
    if (await ask({ title: `Delete ${exam.name}?`, body: 'Only an exam without marks can be deleted.', confirm: 'Delete', danger: true })) await run(() => api(`/exams/${id}`, { method: 'DELETE' }), 'Exam deleted', () => navigate('/exams'));
  };

  return (
    <Page title={exam.name} back="/exams" crumbs={<><Link to="/exams">Exams & marks</Link> / {exam.name}</>} sub={draft ? 'Draft — parents cannot see these marks' : 'Published — marks are locked'}
      actions={manage && (draft
        ? <>
          <Button icon={<Plus />} onClick={() => setAdding(true)}>Add subjects</Button>
          <Button variant="ghost" icon={<Trash2 />} onClick={removeExam}>Delete</Button>
          <Button variant="primary" icon={<Send />} disabled={!exam.sheets.some((s) => s.entered)} onClick={publish}>Publish</Button>
        </>
        : <Button icon={<EyeOff />} onClick={unpublish}>Unpublish</Button>)}>
      <div className="col gap-12">
        {exam.sheets.length === 0 ? (
          <Card pad={false}><Empty icon={<ClipboardList />} title="Nothing to mark yet">{manage ? 'Add subjects for the classes writing this exam.' : 'No subject of this exam is assigned to you.'}</Empty></Card>
        ) : (
          <>
            <div className="row-wrap">
              <div style={{ minWidth: 180 }}>
                <Select aria-label="Section" value={current} onChange={(e) => setSection(e.target.value)}>
                  {sections.map(([sid, label]) => <option key={sid} value={sid}>{label}</option>)}
                </Select>
              </div>
              {manage && <Button onClick={() => setDating(true)}>Date sheet</Button>}
              {manage && <Button onClick={() => openPdf(`/exams/${id}/admit-cards.pdf?sectionId=${current}`).catch(toast.error)}>Admit cards (PDF)</Button>}
              {!draft && <Button icon={<FileText />} onClick={() => openPdf(`/exams/${id}/report-cards.pdf?sectionId=${current}`).catch(toast.error)}>Report cards (PDF)</Button>}
            </div>
            <Card pad={false}>
              {rows.map((s) => (
                <Link key={s.paperId} to={`/exams/${id}/marks/${s.paperId}/${s.sectionId}`} className="m-item">
                  <span className="m-icon"><ClipboardList /></span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="t ellipsis" style={{ display: 'block' }}>{s.subject}</span>
                    <span className="s">Out of {s.maxMarks}{s.parts ? ` · ${s.parts.map((p) => `${p.name} ${p.max}`).join(' + ')}` : ''}</span>
                  </span>
                  <Badge tone={s.entered === 0 ? '' : s.entered < s.total ? 'warn' : 'ok'}>{s.entered}/{s.total}</Badge>
                  <ChevronRight className="chev" />
                </Link>
              ))}
            </Card>
          </>
        )}
      </div>
      {adding && <SubjectsForm examId={id} onClose={() => setAdding(false)} />}
      {dating && rows[0] && <DateSheet examId={id} classId={rows[0].classId} onClose={() => setDating(false)} />}
      {dialog}
    </Page>
  );
}

function SubjectsForm({ examId, onClose }: { examId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: classes = [] } = useClasses();
  const [classIds, setClassIds] = useState<string[]>([]);
  const master = subjectsFor(useSubjects(), classIds);
  const [picked, setPicked] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<string | null>(null);
  const [maxMarks, setMax] = useState('80');
  const [parts, setParts] = useState<{ name: string; max: string }[]>([]);
  const total = parts.reduce((n, p) => n + (Number(p.max) || 0), 0);
  const split = (a: string, am: string, b: string, bm: string) => setParts([{ name: a, max: am }, { name: b, max: bm }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Without a subject master the usual five are suggested.
  const typed = subjects ?? (master.length ? '' : 'English, Hindi, Mathematics, Science, Social Studies');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!classIds.length) return setErr('Pick at least one class.');
    const names = [...new Set([...picked.filter((s) => master.includes(s)), ...typed.split(',').map((s) => s.trim()).filter(Boolean)])];
    if (!names.length) return setErr('Write at least one subject.');
    setBusy(true);
    try {
      await api(`/exams/${examId}/papers`, { method: 'PUT', body: { classIds, subjects: names.map((subject) => (parts.length ? { subject, maxMarks: total, parts: parts.map((p) => ({ name: p.name, max: Number(p.max) })) } : { subject, maxMarks: Number(maxMarks) })) } });
      toast.ok('Subjects added');
      void qc.invalidateQueries({ queryKey: ['exams'] });
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  const all = classIds.length === classes.length;
  return (
    <Modal open onClose={onClose} wide title="Add subjects"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="sub-form" loading={busy}>Add</Button></>}>
      <form id="sub-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Classes">
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="chip" aria-pressed={all} onClick={() => setClassIds(all ? [] : classes.map((c) => c.id))}>All classes</button>
            {classes.map((c) => <button key={c.id} type="button" className="chip" aria-pressed={classIds.includes(c.id)} onClick={() => setClassIds((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}>{c.name}</button>)}
          </div>
        </Field>
        {master.length > 0 && (
          <Field label="Subjects">
            <div className="chips" style={{ flexWrap: 'wrap' }}>
              {master.map((s) => <button key={s} type="button" className="chip" aria-pressed={picked.includes(s)} onClick={() => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]))}>{s}</button>)}
            </div>
          </Field>
        )}
        <Field label={master.length ? 'Other subjects (comma separated)' : 'Subjects (comma separated)'} htmlFor="x-sub"><Input id="x-sub" value={typed} onChange={(e) => setSubjects(e.target.value)} required={!master.length} /></Field>
        <Field label="Marked as">
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="chip" aria-pressed={!parts.length} onClick={() => setParts([])}>One total</button>
            <button type="button" className="chip" onClick={() => split('Theory', '80', 'Internal', '20')}>Theory + Internal</button>
            <button type="button" className="chip" onClick={() => split('Theory', '70', 'Practical', '30')}>Theory + Practical</button>
          </div>
        </Field>
        {parts.length === 0
          ? <Field label="Maximum marks" htmlFor="x-max" hint="Adding an existing subject again changes its maximum marks."><Input id="x-max" type="number" min={1} max={1000} value={maxMarks} onChange={(e) => setMax(e.target.value)} required /></Field>
          : (
            <>
              {parts.map((p, i) => (
                <div key={i} className="row" style={{ gap: 8 }}>
                  <Input aria-label={`Part ${i + 1} name`} value={p.name} maxLength={20} required onChange={(e) => setParts((all) => all.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                  <Input aria-label={`Part ${i + 1} maximum`} type="number" min={1} max={1000} value={p.max} required onChange={(e) => setParts((all) => all.map((x, k) => (k === i ? { ...x, max: e.target.value } : x)))} />
                  {parts.length > 2 && <Button variant="ghost" iconOnly aria-label={`Remove part ${i + 1}`} icon={<Trash2 />} onClick={() => setParts((all) => all.filter((_, k) => k !== i))} />}
                </div>
              ))}
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="small muted">Total {total} marks</span>
                {parts.length < 4 && <Button size="sm" icon={<Plus />} onClick={() => setParts((all) => [...all, { name: '', max: '' }])}>Add part</Button>}
              </div>
            </>
          )}
      </form>
    </Modal>
  );
}
