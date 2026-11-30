import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Button, Card, Input, useToast } from '@/ui';

/** Staff-only notes. The server answers only the class teacher, principal and administrator; others see nothing here. */
export default function StudentNotes({ studentId }: { studentId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<{ id: string; body: string; createdAt: string; author: string | null }[]>(['student-notes', studentId], `/teacher/students/${studentId}/notes`, undefined, { staleTime: 0, retry: false });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!q.data) return null;
  const add = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api(`/teacher/students/${studentId}/notes`, { body: { body: text } });
      setText('');
      void qc.invalidateQueries({ queryKey: ['student-notes', studentId] });
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  return (
    <Card title="Staff notes" pad={false}>
      <form className="row card-b" onSubmit={add}>
        <Input aria-label="New note" placeholder="Behaviour, health, talk with parents…" required minLength={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size="sm" loading={busy}>Add note</Button>
      </form>
      {q.data.map((n) => <div key={n.id} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t">{n.body}</div><div className="s">{n.author} · {fmtDateTime(n.createdAt)} · not shown to parents</div></div></div>)}
    </Card>
  );
}
