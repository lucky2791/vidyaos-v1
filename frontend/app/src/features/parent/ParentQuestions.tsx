import { useState } from 'react';
import { HelpCircle, Plus } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorState, SkeletonList } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';
import { ChildSwitcher, useChild } from './common';

/** Ask the teacher a question about a subject and read the answer here. */
export default function ParentQuestions() {
  const { kids, child, select } = useChild();
  const refresh = useRefresh('questions');
  const [asking, setAsking] = useState(false);
  const q = useApi<{ id: string; subject: string; question: string; status: 'open' | 'answered'; answer: string | null; createdAt: string }[]>(
    ['questions', child?.id], child ? `/parent/children/${child.id}/doubts` : null, undefined, { staleTime: 0 });
  return (
    <Page title="Ask a teacher">
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        <div className="row"><Button variant="primary" icon={<Plus />} onClick={() => setAsking(true)} disabled={!child}>Ask a question</Button></div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty icon={<HelpCircle />} title="No questions yet" /> : (
          <Card pad={false}>
            {q.data.map((d) => (
              <div key={d.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow">
                  <div className="t">{d.question}</div>
                  <div className="s">{d.subject} · {fmtDate(d.createdAt, 'short')}</div>
                  {d.answer && <div className="s" style={{ color: 'var(--text)' }}>Teacher: {d.answer}</div>}
                </div>
                <Badge tone={d.status === 'answered' ? 'ok' : 'warn'}>{d.status === 'answered' ? 'Answered' : 'Waiting'}</Badge>
              </div>
            ))}
          </Card>
        )}
        {asking && child && <FormModal title={`Question for ${child.firstName}'s teacher`} onClose={() => setAsking(false)} submitLabel="Send"
          fields={[{ key: 'subject', label: 'Subject', required: true, placeholder: 'Maths' }, { key: 'question', label: 'Question', type: 'textarea', required: true }]}
          onSubmit={async (v) => { await api(`/parent/children/${child.id}/doubts`, { body: { subject: v.subject, question: v.question } }); refresh(); }} />}
      </div>
    </Page>
  );
}
