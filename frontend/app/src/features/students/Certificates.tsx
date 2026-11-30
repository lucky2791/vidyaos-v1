import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Button, Card, Empty, Field, Input, Modal, Select, errorMessage, useToast } from '@/ui';

const NAMES: Record<string, string> = { transfer: 'Transfer certificate', bonafide: 'Bonafide certificate', character: 'Character certificate' };

export default function Certificates({ student }: { student: any }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useApi<{ id: string; kind: string; number: string; issuedOn: string }[]>(['certificates', student.id], `/students/${student.id}/certificates`, undefined, { staleTime: 0 });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ kind: 'bonafide', leavingDate: todayLocal(), reason: '', conduct: 'Good', purpose: '', allowDues: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const issue = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<{ id: string }>(`/students/${student.id}/certificates`, { body: v });
      void openPdf(`/certificates/${r.id}.pdf`);
      toast.ok('Certificate issued');
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['certificates', student.id] });
      void qc.invalidateQueries({ queryKey: ['student', student.id] });
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Card title="Certificates" actions={<Button size="sm" onClick={() => { setErr(null); setOpen(true); }}>Issue certificate</Button>} pad={false}>
      {!q.data?.length ? <Empty title="None issued" /> : q.data.map((c) => (
        <div key={c.id} className="m-item" style={{ cursor: 'default' }}>
          <div className="grow"><div className="t">{NAMES[c.kind]}</div><div className="s">{c.number} · {fmtDate(c.issuedOn)}</div></div>
          <Button size="sm" onClick={() => openPdf(`/certificates/${c.id}.pdf`)}>Print</Button>
        </div>
      ))}
      <Modal open={open} onClose={() => setOpen(false)} title="Issue a certificate" footer={<><Button onClick={() => setOpen(false)}>Close</Button><Button variant="primary" type="submit" form="cert-form" loading={busy}>Issue & print</Button></>}>
        <form id="cert-form" className="col gap-12" onSubmit={issue}>
          {err && <Alert tone="bad">{err}</Alert>}
          <Field label="Certificate" htmlFor="ct-kind"><Select id="ct-kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{Object.entries(NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
          {v.kind === 'bonafide' && <Field label="Purpose (optional)" htmlFor="ct-purpose"><Input id="ct-purpose" value={v.purpose} onChange={(e) => setV({ ...v, purpose: e.target.value })} maxLength={120} /></Field>}
          {v.kind !== 'bonafide' && <Field label="Conduct" htmlFor="ct-conduct"><Input id="ct-conduct" value={v.conduct} onChange={(e) => setV({ ...v, conduct: e.target.value })} maxLength={60} /></Field>}
          {v.kind === 'transfer' && (
            <>
              <Alert tone="warn">The student is marked as having left. Compare the printed format with the one your board requires.</Alert>
              <Field label="Date of leaving" htmlFor="ct-date"><Input id="ct-date" type="date" value={v.leavingDate} onChange={(e) => setV({ ...v, leavingDate: e.target.value })} /></Field>
              <Field label="Reason for leaving" htmlFor="ct-reason"><Input id="ct-reason" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} maxLength={120} /></Field>
              <label className="row gap-8 small"><input type="checkbox" checked={v.allowDues} onChange={(e) => setV({ ...v, allowDues: e.target.checked })} /> Issue even if fees are unpaid</label>
            </>
          )}
        </form>
      </Modal>
    </Card>
  );
}
