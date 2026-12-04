import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Segmented, Select, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';

type Tab = 'doubts' | 'remedial' | 'promotion' | 'observations';
type Sec = { id: string; label: string };

export default function AcademicPage() {
  const { can } = useAuth();
  const tabs = [
    can('marks.enter') && { value: 'doubts' as Tab, label: 'Questions' },
    can('marks.enter') && { value: 'remedial' as Tab, label: 'Support groups' },
    can('exams.manage') && { value: 'promotion' as Tab, label: 'Promotion' },
    { value: 'observations' as Tab, label: 'Observations' },
  ].filter(Boolean) as { value: Tab; label: string }[];
  const [tab, setTab] = useState<Tab>(tabs[0]!.value);
  return (
    <Page title="Academic desk">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={tabs} /></div>
        {tab === 'doubts' ? <Doubts /> : tab === 'remedial' ? <Remedial /> : tab === 'promotion' ? <Promotion /> : <Observations />}
      </div>
    </Page>
  );
}

function SectionPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const q = useApi<Sec[]>(['academic', 'sections'], '/academic/sections');
  return (
    <Field label="Section" htmlFor="ac-sec">
      <Select id="ac-sec" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a section</option>
        {q.data?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </Select>
    </Field>
  );
}

function Doubts() {
  const toast = useToast();
  const refresh = useRefresh('academic');
  const [answering, setAnswering] = useState<{ id: string; question: string } | null>(null);
  const q = useApi<{ id: string; subject: string; question: string; firstName: string; lastName: string; createdAt: string }[]>(['academic', 'doubts'], '/academic/doubts', undefined, { staleTime: 0 });
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <Card pad={false}>
        {q.data.length === 0 ? <Empty title="No open questions" /> : q.data.map((d) => (
          <div key={d.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{d.question}</div><div className="s">{d.subject} · {d.firstName} {d.lastName} · {fmtDate(d.createdAt, 'short')}</div></div>
            <Button size="sm" variant="primary" onClick={() => setAnswering(d)}>Answer</Button>
          </div>
        ))}
      </Card>
      {answering && <FormModal title="Answer" onClose={() => setAnswering(null)} submitLabel="Send to parent"
        fields={[{ key: 'answer', label: answering.question, type: 'textarea', required: true }]}
        onSubmit={async (v) => { await api(`/academic/doubts/${answering.id}/answer`, { body: { answer: v.answer } }); toast.ok('Sent'); refresh(); }} />}
    </>
  );
}

function Remedial() {
  const toast = useToast();
  const refresh = useRefresh('academic');
  const [sectionId, setSectionId] = useState('');
  const [subject, setSubject] = useState('');
  const [threshold, setThreshold] = useState('40');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [naming, setNaming] = useState(false);
  const groups = useApi<{ id: string; name: string; subject: string; meets: string; members: number }[]>(['academic', 'remedial'], '/academic/remedial', undefined, { staleTime: 0 });
  const sug = useApi<{ exam: string | null; items: { studentId: string; name: string; marks: number; maxMarks: number; percent: number }[] }>(
    ['academic', 'suggest', sectionId, subject, threshold], sectionId && subject.trim().length >= 2 ? '/academic/remedial/suggest' : null,
    { sectionId, subject: subject.trim(), threshold: Number(threshold) || 40 }, { staleTime: 0 });
  const chosen = (sug.data?.items ?? []).filter((i) => picked[i.studentId] ?? true);
  return (
    <>
      <Card title="Who needs help? (from published marks)">
        <div className="col gap-8">
          <SectionPick value={sectionId} onChange={(v) => { setSectionId(v); setPicked({}); }} />
          <Field label="Subject" htmlFor="rm-sub"><input id="rm-sub" className="input" placeholder="Maths" value={subject} onChange={(e) => { setSubject(e.target.value); setPicked({}); }} /></Field>
          <Field label="Below (percent)" htmlFor="rm-th"><input id="rm-th" className="input" type="number" min={1} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
        </div>
        {sug.data && (
          <div className="mt-4">
            {sug.data.items.length === 0 ? <Empty title={sug.data.exam ? 'Nobody is below the line' : 'No published marks for this subject yet'} /> : (
              <>
                <div className="s">Latest paper: {sug.data.exam}</div>
                {sug.data.items.map((i) => (
                  <label key={i.studentId} className="m-item" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={picked[i.studentId] ?? true} onChange={(e) => setPicked({ ...picked, [i.studentId]: e.target.checked })} />
                    <span className="grow"><span className="t">{i.name}</span><span className="s"> {i.marks}/{i.maxMarks} · {i.percent}%</span></span>
                  </label>
                ))}
                <div className="mt-4"><Button variant="primary" disabled={!chosen.length} onClick={() => setNaming(true)}>Make a group of {chosen.length}</Button></div>
              </>
            )}
          </div>
        )}
      </Card>
      <Card title="My support groups" pad={false}>
        {!groups.data || groups.data.length === 0 ? <Empty title="No groups yet" /> : groups.data.map((g) => (
          <div key={g.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{g.name}</div><div className="s">{g.subject} · {g.members} students{g.meets ? ` · ${g.meets}` : ''}</div></div></div>
        ))}
      </Card>
      {naming && <FormModal title="New support group" onClose={() => setNaming(false)} submitLabel="Create and tell parents"
        fields={[{ key: 'name', label: 'Name', required: true, placeholder: `${subject} support` }, { key: 'meets', label: 'When it meets', placeholder: 'Tue 3:30' }]}
        onSubmit={async (v) => {
          await api('/academic/remedial', { body: { name: v.name, subject: subject.trim(), sectionId, threshold: Number(threshold) || 40, meets: v.meets, studentIds: chosen.map((c) => c.studentId) } });
          toast.ok('Group created. The parents have been told.'); setPicked({}); refresh();
        }} />}
    </>
  );
}

const SUGGEST_TONE = { promote: 'ok', review: 'warn', hold: 'bad' } as const;

function Promotion() {
  const toast = useToast();
  const refresh = useRefresh('academic');
  const [sectionId, setSectionId] = useState('');
  const [hold, setHold] = useState<{ id: string; name: string } | null>(null);
  const q = useApi<{
    year: string; decided: number; rules: { passPercent: number; minAttendance: number; reviewAttendance: number };
    items: { studentId: string; name: string; attendancePercent: number | null; failedPapers: number; averagePercent: number | null; suggestion: keyof typeof SUGGEST_TONE; decision: 'promote' | 'hold' | null; remark: string | null }[];
  }>(['academic', 'promotion', sectionId], sectionId ? '/academic/promotion' : null, { sectionId }, { staleTime: 0 });
  const promote = async (id: string) => { try { await api(`/academic/promotion/${id}`, { method: 'PUT', body: { decision: 'promote' } }); } catch (e) { toast.error(e); } finally { refresh(); } };
  return (
    <>
      <SectionPick value={sectionId} onChange={setSectionId} />
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <>
          <Alert tone="info" title={`Year ${q.data.year}`}>A suggestion is only a suggestion. A hold needs your reason, and the parent is not told automatically, so speak to the family first. Held back: {q.data.rules.minAttendance}% attendance or 3 failed papers (below {q.data.rules.passPercent}%).</Alert>
          <Stat label="Decided" value={`${q.data.decided} of ${q.data.items.length}`} />
          <Card pad={false}>
            {q.data.items.map((i) => (
              <div key={i.studentId} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow"><div className="t">{i.name}</div><div className="s">Attendance {i.attendancePercent ?? '-'}% · average {i.averagePercent ?? '-'}% · {i.failedPapers} failed papers{i.remark ? ` · ${i.remark}` : ''}</div></div>
                <Badge tone={SUGGEST_TONE[i.suggestion]}>{i.suggestion}</Badge>
                {i.decision ? <Badge tone={i.decision === 'promote' ? 'ok' : 'bad'}>{i.decision === 'promote' ? 'Promoted' : 'Held back'}</Badge> : null}
                <Button size="sm" onClick={() => promote(i.studentId)}>Promote</Button>
                <Button size="sm" onClick={() => setHold({ id: i.studentId, name: i.name })}>Hold back</Button>
              </div>
            ))}
          </Card>
        </>
      )}
      {hold && <FormModal title={`Hold back ${hold.name}`} onClose={() => setHold(null)}
        fields={[{ key: 'remark', label: 'Reason', type: 'textarea', required: true }]}
        onSubmit={async (v) => { await api(`/academic/promotion/${hold.id}`, { method: 'PUT', body: { decision: 'hold', remark: v.remark } }); refresh(); }} />}
    </>
  );
}

const AREAS = [['planning', 'Planning'], ['delivery', 'Delivery'], ['engagement', 'Engagement'], ['assessment', 'Assessment'], ['management', 'Class management']] as const;

function Observations() {
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefresh('academic');
  const [adding, setAdding] = useState(false);
  const mine = useApi<{ id: string; subject: string; observedOn: string; overall: number; strengths: string; nextSteps: string }[]>(['academic', 'obs-me'], '/academic/observations/me', undefined, { staleTime: 0 });
  const all = useApi<{ id: string; teacherName: string; subject: string; observedOn: string; overall: number; status: string }[]>(['academic', 'obs-all'], can('observation.manage') ? '/academic/observations' : null, undefined, { staleTime: 0 });
  const staff = useApi<{ id: string; name: string }[]>(['academic', 'staff'], adding ? '/academic/staff' : null);
  const share = async (id: string) => { try { await api(`/academic/observations/${id}/share`, { method: 'POST' }); toast.ok('Shared with the teacher'); } catch (e) { toast.error(e); } finally { refresh(); } };
  return (
    <>
      {can('observation.manage') && (
        <>
          <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>New observation</Button></div>
          <Card title="Written by us" pad={false}>
            {!all.data || all.data.length === 0 ? <Empty title="No observations yet" /> : all.data.map((o) => (
              <div key={o.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow"><div className="t">{o.teacherName} · {o.subject || 'Class'}</div><div className="s">{fmtDate(o.observedOn, 'short')} · overall {o.overall}/4</div></div>
                {o.status === 'draft' ? <Button size="sm" variant="primary" onClick={() => share(o.id)}>Share with teacher</Button> : <Badge tone="ok">Shared</Badge>}
              </div>
            ))}
          </Card>
        </>
      )}
      <Card title="Shared with me" pad={false}>
        {!mine.data || mine.data.length === 0 ? <Empty title="Nothing shared with you" /> : mine.data.map((o) => (
          <div key={o.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{o.subject || 'Class'} · {fmtDate(o.observedOn, 'short')} · overall {o.overall}/4</div><div className="s">Strengths: {o.strengths || '-'} · Next: {o.nextSteps || '-'}</div></div>
          </div>
        ))}
      </Card>
      {adding && staff.data && <FormModal title="Class observation" onClose={() => setAdding(false)} initial={{ observedOn: todayLocal(), ...Object.fromEntries(AREAS.map(([k]) => [k, '3'])) }}
        fields={[
          { key: 'teacherId', label: 'Teacher', type: 'select', options: staff.data.map((s) => ({ value: s.id, label: s.name })) },
          { key: 'subject', label: 'Subject' }, { key: 'observedOn', label: 'Date', type: 'date', required: true },
          ...AREAS.map(([k, label]) => ({ key: k, label: `${label} (1 to 4)`, type: 'select' as const, options: [1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) })) })),
          { key: 'strengths', label: 'Strengths', type: 'textarea' }, { key: 'nextSteps', label: 'Next steps', type: 'textarea' },
        ]}
        onSubmit={async (v) => {
          await api('/academic/observations', { body: {
            teacherId: v.teacherId, subject: v.subject, observedOn: v.observedOn, strengths: v.strengths, nextSteps: v.nextSteps,
            ratings: Object.fromEntries(AREAS.map(([k]) => [k, Number(v[k])])),
          } });
          refresh();
        }} />}
    </>
  );
}
