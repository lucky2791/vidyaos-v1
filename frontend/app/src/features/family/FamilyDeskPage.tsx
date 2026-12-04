import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Segmented, Select, SkeletonList, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, opt, useRefresh } from '../kit';

type Tab = 'surveys' | 'scholarships' | 'cards' | 'ebooks';

export default function FamilyDeskPage() {
  const { can } = useAuth();
  const tabs = [
    can('circulars.write') && { value: 'surveys' as Tab, label: 'Surveys' },
    can('fees.write') && { value: 'scholarships' as Tab, label: 'Scholarships' },
    can('marks.enter') && { value: 'cards' as Tab, label: 'Flashcards' },
    can('library.manage') && { value: 'ebooks' as Tab, label: 'E-books' },
  ].filter(Boolean) as { value: Tab; label: string }[];
  const [tab, setTab] = useState<Tab>(tabs[0]?.value ?? 'surveys');
  return (
    <Page title="Parent services">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={tabs} /></div>
        {tab === 'surveys' ? <Surveys /> : tab === 'scholarships' ? <Scholarships /> : tab === 'cards' ? <Cards /> : <Ebooks />}
      </div>
    </Page>
  );
}

function useClasses() {
  return useApi<{ id: string; name: string }[]>(['family', 'classes'], '/classes');
}

function Surveys() {
  const refresh = useRefresh('family');
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const list = useApi<{ id: string; title: string; closesOn: string; responses: number }[]>(['family', 'surveys-admin'], '/family/surveys', undefined, { staleTime: 0 });
  const res = useApi<{ title: string; responses: number; questions: { id: string; text: string; type: string; average?: number | null; counts?: { option: string; count: number }[]; comments?: string[] }[] }>(
    ['family', 'survey-results', viewing], viewing ? `/family/surveys/${viewing}/results` : null, undefined, { staleTime: 0 });
  return (
    <>
      <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>New survey</Button></div>
      <Card pad={false}>
        {!list.data ? <SkeletonList /> : list.data.length === 0 ? <Empty title="No surveys yet" /> : list.data.map((s) => (
          <div key={s.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{s.title}</div><div className="s">closes {fmtDate(s.closesOn, 'short')} · {s.responses} answers</div></div>
            <Button size="sm" onClick={() => setViewing(s.id)}>Results</Button>
          </div>
        ))}
      </Card>
      {res.data && (
        <Card title={`${res.data.title} · ${res.data.responses} answers`} actions={<Button size="sm" onClick={() => setViewing(null)}>Close</Button>}>
          {res.data.questions.map((q) => (
            <div key={q.id} className="mb-4">
              <div className="t">{q.text}</div>
              {q.type === 'rating' && <div className="s">Average {q.average ?? '-'} of 5</div>}
              {q.type === 'choice' && q.counts?.map((c) => <div key={c.option} className="s">{c.option}: {c.count}</div>)}
              {q.type === 'text' && (q.comments?.length ? q.comments.map((c, i) => <div key={i} className="s">“{c}”</div>) : <div className="s">No comments</div>)}
            </div>
          ))}
        </Card>
      )}
      {adding && (
        <FormModal title="New survey" onClose={() => setAdding(false)}
          fields={[
            { key: 'title', label: 'Title', required: true }, { key: 'closesOn', label: 'Closes on', type: 'date', required: true },
            { key: 'rating', label: 'Rating question (1 to 5)', placeholder: 'How happy are you with the school?' },
            { key: 'choice', label: 'Choice question', placeholder: 'What do you value most?' },
            { key: 'options', label: 'Choices, separated by commas', placeholder: 'Teaching, Sports, Safety' },
            { key: 'text', label: 'Open question', placeholder: 'Anything else you would like to tell us?' },
          ]}
          onSubmit={async (v) => {
            const questions: unknown[] = [];
            if (opt(v.rating)) questions.push({ id: 'rating', text: v.rating!.trim(), type: 'rating' });
            if (opt(v.choice)) questions.push({ id: 'choice', text: v.choice!.trim(), type: 'choice', options: (v.options ?? '').split(',').map((o) => o.trim()).filter(Boolean) });
            if (opt(v.text)) questions.push({ id: 'text', text: v.text!.trim(), type: 'text' });
            await api('/family/surveys', { body: { title: v.title, closesOn: v.closesOn, questions } });
            refresh();
          }} />
      )}
    </>
  );
}

function Scholarships() {
  const toast = useToast();
  const refresh = useRefresh('family');
  const [deciding, setDeciding] = useState<string | null>(null);
  const q = useApi<{ id: string; scheme: string; reason: string; firstName: string; lastName: string; createdAt: string }[]>(['family', 'scholarships-admin'], '/family/scholarships', undefined, { staleTime: 0 });
  return (
    <>
      <Alert tone="info" title="Approving records the discount only.">The accounts office applies it to the student's fees.</Alert>
      <Card pad={false}>
        {!q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty title="No applications waiting" /> : q.data.map((a) => (
          <div key={a.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
            <div className="grow"><div className="t">{a.firstName} {a.lastName} · {a.scheme}</div><div className="s">{a.reason}</div></div>
            <Button size="sm" variant="primary" onClick={() => setDeciding(a.id)}>Decide</Button>
          </div>
        ))}
      </Card>
      {deciding && (
        <FormModal title="Decision" onClose={() => setDeciding(null)}
          fields={[
            { key: 'decision', label: 'Decision', type: 'select', options: [{ value: 'approved', label: 'Approve' }, { value: 'rejected', label: 'Do not approve' }] },
            { key: 'discount', label: 'Discount percent (if approved)', type: 'number' }, { key: 'note', label: 'Note for the parent', type: 'textarea' },
          ]}
          onSubmit={async (v) => {
            await api(`/family/scholarships/${deciding}/decide`, { body: { decision: v.decision, discountPercent: v.decision === 'approved' ? Number(v.discount) || undefined : undefined, note: v.note } });
            toast.ok('Recorded. The parent is told.'); refresh();
          }} />
      )}
    </>
  );
}

function Cards() {
  const refresh = useRefresh('family');
  const toast = useToast();
  const [classId, setClassId] = useState('');
  const [adding, setAdding] = useState(false);
  const classes = useClasses();
  const q = useApi<{ id: string; subject: string; front: string; back: string }[]>(['family', 'cards-admin', classId], classId ? '/family/flashcards' : null, { classId }, { staleTime: 0 });
  const remove = async (id: string) => { try { await api(`/family/flashcards/${id}`, { method: 'DELETE' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  return (
    <>
      <Field label="Class" htmlFor="fc-class">
        <Select id="fc-class" value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Choose a class</option>{classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      </Field>
      {classId && <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Add a card</Button></div>}
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <Card pad={false}>
          {q.data.length === 0 ? <Empty title="No cards for this class" /> : q.data.map((c) => (
            <div key={c.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="t">{c.front}</div><div className="s">{c.subject} · {c.back}</div></div>
              <Button size="sm" aria-label="Remove card" icon={<Trash2 />} onClick={() => remove(c.id)} />
            </div>
          ))}
        </Card>
      )}
      {adding && <FormModal title="New flashcard" onClose={() => setAdding(false)}
        fields={[{ key: 'subject', label: 'Subject', required: true }, { key: 'front', label: 'Question', required: true }, { key: 'back', label: 'Answer', required: true }]}
        onSubmit={async (v) => { await api('/family/flashcards', { body: { classId, subject: v.subject, front: v.front, back: v.back } }); refresh(); }} />}
    </>
  );
}

function Ebooks() {
  const refresh = useRefresh('family');
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const classes = useClasses();
  const q = useApi<{ id: string; title: string; subject: string; url: string }[]>(['family', 'ebooks-admin'], '/family/ebooks', undefined, { staleTime: 0 });
  const remove = async (id: string) => { try { await api(`/family/ebooks/${id}`, { method: 'DELETE' }); } catch (e) { toast.error(e); } finally { refresh(); } };
  return (
    <>
      <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Add an e-book link</Button></div>
      <Card pad={false}>
        {!q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty title="No e-books yet" /> : q.data.map((b) => (
          <div key={b.id} className="m-item" style={{ cursor: 'default' }}>
            <div className="grow"><div className="t">{b.title}</div><div className="s">{b.subject || 'All subjects'} · <Badge>{new URL(b.url).hostname}</Badge></div></div>
            <Button size="sm" aria-label="Remove e-book" icon={<Trash2 />} onClick={() => remove(b.id)} />
          </div>
        ))}
      </Card>
      {adding && <FormModal title="E-book" onClose={() => setAdding(false)}
        fields={[
          { key: 'title', label: 'Title', required: true }, { key: 'subject', label: 'Subject' }, { key: 'url', label: 'Link (https)', required: true },
          { key: 'classId', label: 'For', type: 'select', options: [{ value: '', label: 'Every class' }, ...(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))] },
        ]}
        onSubmit={async (v) => { await api('/family/ebooks', { body: { title: v.title, subject: v.subject, url: v.url, classId: opt(v.classId) } }); refresh(); }} />}
    </>
  );
}
