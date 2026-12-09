import { useEffect, useState, type FormEvent } from 'react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Input, Modal, SkeletonList, errorMessage, useToast } from '@/ui';

interface Row { classId: string; className: string; subject: string; date: string | null; startTime: string | null; endTime: string | null }

/** When each paper of one class is held. It is printed on the admit cards. */
export default function DateSheet({ examId, classId, onClose }: { examId: string; classId: string; onClose: () => void }) {
  const toast = useToast();
  const q = useApi<Row[]>(['exams', examId, 'datesheet'], `/exams/${examId}/datesheet`, undefined, { staleTime: 0 });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [allClasses, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (q.data) setRows((now) => now ?? q.data.filter((r) => r.classId === classId)); }, [q.data, classId]);

  const set = (subject: string, change: Partial<Row>) => setRows((r) => r!.map((x) => (x.subject === subject ? { ...x, ...change } : x)));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const entries = rows!.map((r) => ({ subject: r.subject, date: r.date || null, startTime: r.startTime || null, endTime: r.endTime || null }));
      await api(`/exams/${examId}/datesheet`, { method: 'PUT', body: { classId, allClasses, entries } });
      toast.ok('Date sheet saved');
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };

  return (
    <Modal open wide onClose={onClose} title={`Date sheet${rows?.[0] ? ` · ${rows[0].className}` : ''}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="ds-form" loading={busy} disabled={!rows?.length}>Save</Button></>}>
      <form id="ds-form" className="col gap-12" onSubmit={submit}>
        {(err || q.error) && <Alert tone="bad">{err ?? errorMessage(q.error)}</Alert>}
        {!rows ? <SkeletonList rows={4} /> : rows.map((r) => (
          <div key={r.subject} className="row-wrap gap-8">
            <span className="bold" style={{ minWidth: 130, flex: 1 }}>{r.subject}</span>
            <Input type="date" aria-label={`${r.subject} date`} value={r.date ?? ''} onChange={(e) => set(r.subject, { date: e.target.value })} style={{ width: 160 }} />
            <Input type="time" aria-label={`${r.subject} starts`} value={r.startTime ?? ''} onChange={(e) => set(r.subject, { startTime: e.target.value })} style={{ width: 120 }} />
            <Input type="time" aria-label={`${r.subject} ends`} value={r.endTime ?? ''} onChange={(e) => set(r.subject, { endTime: e.target.value })} style={{ width: 120 }} />
          </div>
        ))}
        <label className="row gap-8 small"><input type="checkbox" checked={allClasses} onChange={(e) => setAll(e.target.checked)} /> Use these dates for the same subjects in every class</label>
      </form>
    </Modal>
  );
}
