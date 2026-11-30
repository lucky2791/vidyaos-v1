import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { inr, todayLocal } from '@/lib/format';
import { Alert, Button, Field, Input, Modal, errorMessage, useToast } from '@/ui';

interface Result { total: number; valid: number; created: number; totalPaise: number; errors: { row: number; message: string }[] }

/** Unpaid fees from the school's earlier records, from a CSV of admission number and amount. */
export default function OldDues({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [dueDate, setDueDate] = useState(todayLocal());
  const [checked, setChecked] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = !!checked && checked.errors.length === 0 && checked.valid > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api<Result>('/fees/old-dues/import', { body: { csv, dueDate, dryRun: !ready } });
      if (r.created) {
        toast.ok(`${r.created} students billed, ${inr(r.totalPaise)}`);
        void qc.invalidateQueries({ queryKey: ['invoices'] });
        onClose();
      } else setChecked(r);
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title="Bring in old dues" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="old-dues" loading={busy}>{ready ? 'Create these bills' : 'Check the file'}</Button></>}>
      <form id="old-dues" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <p className="small muted">A CSV with the headings <b>admission_no,amount</b> (rupees). Each student gets one bill called "Previous dues". Nothing is saved until every row is right.</p>
        <Field label="File" htmlFor="od-file"><input id="od-file" type="file" accept=".csv,text/csv" onChange={(e) => { void e.target.files?.[0]?.text().then((t) => { setCsv(t); setChecked(null); }); }} /></Field>
        <Field label="Or paste here" htmlFor="od-text"><textarea id="od-text" className="input" rows={6} required value={csv} onChange={(e) => { setCsv(e.target.value); setChecked(null); }} placeholder={'admission_no,amount\nADM-1001,2500'} /></Field>
        <Field label="Due date" htmlFor="od-due"><Input id="od-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        {checked && (checked.errors.length
          ? <Alert tone="bad">{checked.errors.slice(0, 8).map((x) => <div key={x.row}>Row {x.row}: {x.message}</div>)}{checked.errors.length > 8 && <div>and {checked.errors.length - 8} more</div>}</Alert>
          : <Alert tone="ok">{checked.valid} students, {inr(checked.totalPaise)} in all. Press "Create these bills" to save.</Alert>)}
      </form>
    </Modal>
  );
}
