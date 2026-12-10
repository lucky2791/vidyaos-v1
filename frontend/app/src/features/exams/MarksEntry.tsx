import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Save, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fullName } from '@/lib/format';
import { Alert, Button, Card, Empty, ErrorState, Input, SkeletonList, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

interface Student { id: string; firstName: string; lastName: string; rollNo: number | null; admissionNo: string; marks: number | null; absent: boolean; parts: number[] | null }
interface SheetData { examName: string; status: 'draft' | 'published'; subject: string; maxMarks: number; parts: { name: string; max: number }[] | null; sectionLabel: string; students: Student[] }
type Draft = { marks: string; absent: boolean; parts: string[] };

export default function MarksEntry() {
  const { id = '', paperId = '', sectionId = '' } = useParams();
  const { can } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const back = `/exams/${id}`;
  const q = useApi<SheetData>(['exams', 'sheet', paperId, sectionId], `/exams/papers/${paperId}/marks`, { sectionId }, { staleTime: 0 });
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);

  if (q.error && !q.data) return <Page title="Marks" back={back}><ErrorState error={q.error} onRetry={() => q.refetch()} /></Page>;
  if (!q.data) return <Page title="Marks" back={back}><SkeletonList rows={10} /></Page>;

  const sheet = q.data;
  const editable = sheet.status === 'draft';
  const split = sheet.parts;
  const valueOf = (s: Student): Draft => edits[s.id] ?? { marks: s.marks === null ? '' : String(s.marks), absent: s.absent, parts: split?.map((_, i) => (s.parts?.[i] === undefined ? '' : String(s.parts[i]))) ?? [] };
  const wrong = (value: string, max: number) => value !== '' && !(Number(value) >= 0 && Number(value) <= max && Number.isInteger(Number(value) * 2));
  /** A split subject needs every part, or none. */
  const unfinished = (d: Draft) => !!split && d.parts.some((v) => v !== '') && d.parts.some((v) => v === '');
  const invalid = (d: Draft) => !d.absent && (split ? unfinished(d) || split.some((p, i) => wrong(d.parts[i] ?? '', p.max)) : wrong(d.marks, sheet.maxMarks));
  const changed = Object.keys(edits).length;
  const bad = sheet.students.filter((s) => invalid(valueOf(s))).length;

  const save = async () => {
    setSaving(true);
    try {
      const entries = Object.entries(edits).map(([studentId, d]) => (split
        ? { studentId, absent: d.absent, marks: null, parts: d.parts.map((v) => (d.absent || v === '' ? null : Number(v))) }
        : { studentId, absent: d.absent, marks: d.absent || d.marks === '' ? null : Number(d.marks) }));
      await api(`/exams/papers/${paperId}/marks`, { method: 'PUT', body: { sectionId, entries } });
      await q.refetch();
      setEdits({});
      void qc.invalidateQueries({ queryKey: ['exams', id] });
      toast.ok('Marks saved');
    } catch (e) { toast.error(e); } finally { setSaving(false); }
  };
  const removePaper = async () => {
    if (!(await ask({ title: `Remove ${sheet.subject}?`, body: 'It is removed for every section of this class. Only a subject without marks can be removed.', confirm: 'Remove', danger: true }))) return;
    try {
      await api(`/exams/papers/${paperId}`, { method: 'DELETE' });
      void qc.invalidateQueries({ queryKey: ['exams'] });
      navigate(back);
    } catch (e) { toast.error(e); }
  };

  return (
    <Page title={`${sheet.subject} · ${sheet.sectionLabel}`} back={back} sub={`${sheet.examName} · out of ${sheet.maxMarks}${split ? ` (${split.map((p) => `${p.name} ${p.max}`).join(' + ')})` : ''}`}
      actions={editable && can('exams.manage') && <Button variant="ghost" icon={<Trash2 />} onClick={removePaper}>Remove subject</Button>}>
      <div className="stack">
        {!editable && <Alert tone="info">Results are published, so marks are locked.</Alert>}
        {bad > 0 && <Alert tone="bad">{split ? 'Enter every part, each within its maximum, in steps of 0.5.' : `Marks must be between 0 and ${sheet.maxMarks}, in steps of 0.5.`}</Alert>}
        <Card pad={false}>
          {sheet.students.length === 0 ? <Empty title="No students in this section" /> : (
            <div className="roster">
              {sheet.students.map((s) => {
                const d = valueOf(s);
                const set = (next: Draft) => setEdits((x) => ({ ...x, [s.id]: next }));
                return (
                  <div key={s.id} className="roster-row">
                    <span className="roll">{s.rollNo ?? '–'}</span>
                    <div className="grow" style={{ minWidth: 0 }}><div className="bold ellipsis">{fullName(s)}</div><div className="tiny muted ellipsis">{s.admissionNo}</div></div>
                    {split ? split.map((p, i) => (
                      <Input key={p.name} type="number" inputMode="decimal" min={0} max={p.max} step={0.5} style={{ width: 70 }} placeholder={p.name} title={`${p.name} out of ${p.max}`}
                        invalid={!d.absent && (wrong(d.parts[i] ?? '', p.max) || (unfinished(d) && !d.parts[i]))} aria-label={`${p.name} marks for ${fullName(s)}`}
                        value={d.absent ? '' : d.parts[i] ?? ''} disabled={!editable || d.absent} onChange={(e) => set({ ...d, parts: split.map((_, k) => (k === i ? e.target.value : d.parts[k] ?? '')), absent: false })} />
                    )) : (
                      <Input type="number" inputMode="decimal" min={0} max={sheet.maxMarks} step={0.5} style={{ width: 84 }} invalid={invalid(d)}
                        aria-label={`Marks for ${fullName(s)}`} value={d.absent ? '' : d.marks} disabled={!editable || d.absent} onChange={(e) => set({ ...d, marks: e.target.value, absent: false })} />
                    )}
                    <label className="row small" style={{ gap: 4 }}>
                      <input type="checkbox" aria-label={`${fullName(s)} absent`} checked={d.absent} disabled={!editable} onChange={(e) => set({ marks: '', parts: split?.map(() => '') ?? [], absent: e.target.checked })} />AB
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
        {editable && sheet.students.length > 0 && (
          <>
            <div style={{ height: 70 }} />
            <div className="sticky-bar">
              <span className="grow small muted">{changed ? `${changed} unsaved` : 'Saved'} · needs internet</span>
              <Button variant="primary" icon={<Save />} loading={saving} disabled={!changed || bad > 0} onClick={save}>Save marks</Button>
            </div>
          </>
        )}
      </div>
      {dialog}
    </Page>
  );
}
