import { useState } from 'react';
import { CheckCircle2, Download, FileUp } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api, download } from '@/lib/api';
import { Alert, Button, Modal, errorMessage, useToast } from '@/ui';

interface Result { total: number; valid: number; created: number; errors: { row: number; message: string }[] }

/** Bulk import: pick a CSV → validate every row (dry run) → import when clean. */
export function ImportStudents({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [csv, setCsv] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setName(file.name); setResult(null); setErr(null);
    const text = await file.text();
    setCsv(text);
    setBusy(true);
    try { setResult(await api<Result>('/students/import', { body: { csv: text, dryRun: true } })); }
    catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  const run = async () => {
    if (!csv) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<Result>('/students/import', { body: { csv, dryRun: false } });
      setResult(r);
      if (r.created) {
        toast.ok(`${r.created} students imported`);
        void qc.invalidateQueries({ queryKey: ['students'] });
        void qc.invalidateQueries({ queryKey: ['classes'] });
      }
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  const done = result && result.created > 0;
  return (
    <Modal open={open} onClose={onClose} title="Import students from CSV"
      footer={done ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!result || result.errors.length > 0 || result.valid === 0} onClick={run}>Import {result?.valid ?? ''} students</Button></>}>
      <div className="col gap-16">
        <ol className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Download the template and fill one row per student. Class and section names must match exactly (e.g. "Class 5", "A").</li>
          <li>Choose the file. Every row is checked before anything is saved.</li>
          <li>Guardian phone numbers become parent app logins automatically.</li>
        </ol>
        <div className="row-wrap">
          <Button icon={<Download />} onClick={() => download('/students/import/template.csv')}>Download template</Button>
          <label className="btn btn-soft" style={{ cursor: 'pointer' }}>
            <FileUp />{name || 'Choose CSV file'}
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </label>
        </div>
        {err && <Alert tone="bad">{err}</Alert>}
        {busy && !result && <div className="small muted">Checking rows…</div>}
        {result && done && <Alert tone="ok" title="Import complete">{result.created} students were added.</Alert>}
        {result && !done && result.errors.length === 0 && <Alert tone="ok" title="Ready to import"><span className="row gap-4"><CheckCircle2 size={14} />All {result.valid} rows are valid.</span></Alert>}
        {result && result.errors.length > 0 && (
          <Alert tone="warn" title={`${result.errors.length} row${result.errors.length > 1 ? 's need' : ' needs'} fixing — nothing was imported`}>
            <div style={{ maxHeight: 200, overflow: 'auto', marginTop: 6 }}>
              {result.errors.slice(0, 50).map((e) => <div key={e.row} className="small"><b>Row {e.row}:</b> {e.message}</div>)}
            </div>
          </Alert>
        )}
      </div>
    </Modal>
  );
}
