import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fullName } from '@/lib/format';
import { Alert, Button, Card, Empty, Field, Input, Select, SkeletonList, Textarea, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

/** What a class teacher does beyond attendance and marks. */
export default function MyClassPage() {
  const sections = useApi<{ id: string; label: string }[]>(['my-class'], '/teacher/sections');
  const today = useApi<any>(['substitutions-mine'], '/teacher/substitutions', undefined, { staleTime: 0 });
  const [section, setSection] = useState('');
  const list = sections.data ?? [];
  const current = section || list[0]?.id || '';
  return (
    <Page title="My class" sub="Notices, report card remarks and today's cover">
      <div className="stack">
        {(today.data?.items.length ?? 0) > 0 && (
          <Card title="You are covering today" pad={false}>
            {today.data.items.map((s: any) => <div key={s.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{s.sectionLabel}</div><div className="s">{s.period}</div></div></div>)}
          </Card>
        )}
        {!sections.data ? <SkeletonList /> : list.length === 0 ? <Empty title="You are not a class teacher">The office sets the class teacher under Classes & calendar.</Empty> : (
          <>
            {list.length > 1 && <Field label="Section" htmlFor="mc-section"><Select id="mc-section" value={current} onChange={(e) => setSection(e.target.value)}>{list.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>}
            <Notice key={`n-${current}`} sectionId={current} label={list.find((s) => s.id === current)?.label ?? ''} />
            <Remarks key={`r-${current}`} sectionId={current} />
          </>
        )}
      </div>
    </Page>
  );
}

function Notice({ sectionId, label }: { sectionId: string; label: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [v, setV] = useState({ title: '', body: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('/teacher/notices', { body: { sectionId, ...v } });
      toast.ok('Notice sent');
      setV({ title: '', body: '' });
      void qc.invalidateQueries({ queryKey: ['circulars'] });
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Card title={`Notice to the parents of ${label}`}>
      <form className="col gap-12" onSubmit={send}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Title" htmlFor="nt-title"><Input id="nt-title" required minLength={3} maxLength={140} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Message" htmlFor="nt-body"><Textarea id="nt-body" required minLength={3} rows={4} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        <div><Button variant="primary" type="submit" loading={busy}>Send notice</Button></div>
      </form>
    </Card>
  );
}

function Remarks({ sectionId }: { sectionId: string }) {
  const toast = useToast();
  const exams = useApi<any>(['exams-list'], '/exams');
  const items: any[] = Array.isArray(exams.data) ? exams.data : exams.data?.items ?? [];
  const [exam, setExam] = useState('');
  const current = exam || items[0]?.id || '';
  const q = useApi<any[]>(['remarks', current, sectionId], current ? `/teacher/exams/${current}/remarks` : null, { sectionId }, { staleTime: 0 });
  const [text, setText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(Object.fromEntries((q.data ?? []).map((r) => [r.studentId, r.remark]))); }, [q.data]);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/teacher/exams/${current}/remarks`, { method: 'PUT', body: { sectionId, remarks: (q.data ?? []).map((r) => ({ studentId: r.studentId, remark: text[r.studentId] ?? '' })) } });
      toast.ok('Remarks saved. They print on the report card.');
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  if (!items.length) return null;
  return (
    <Card title="Report card remarks">
      <div className="col gap-12">
        <Field label="Exam" htmlFor="rm-exam"><Select id="rm-exam" value={current} onChange={(e) => setExam(e.target.value)}>{items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        {!q.data ? <SkeletonList /> : q.data.map((r) => (
          <Field key={r.studentId} label={`${r.rollNo ?? '—'} · ${fullName(r)}`} htmlFor={`rm-${r.studentId}`}>
            <Input id={`rm-${r.studentId}`} maxLength={200} value={text[r.studentId] ?? ''} onChange={(e) => setText({ ...text, [r.studentId]: e.target.value })} />
          </Field>
        ))}
        <div><Button variant="primary" loading={busy} disabled={!q.data?.length} onClick={save}>Save remarks</Button></div>
      </div>
    </Card>
  );
}
