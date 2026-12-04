import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useApi } from '@/lib/query';
import { useDebounced } from '@/lib/hooks';
import { fullName } from '@/lib/format';
import { Alert, Avatar, Button, Field, Input, Modal, Select, Textarea, errorMessage } from '@/ui';

export interface FieldSpec {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'money' | 'textarea' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
}

/** A small modal form: the caller turns the typed-in strings into the request. */
export function FormModal({ title, fields, initial = {}, submitLabel = 'Save', onSubmit, onClose }: {
  title: string; fields: FieldSpec[]; initial?: Record<string, string>; submitLabel?: string;
  onSubmit: (v: Record<string, string>) => Promise<unknown>; onClose: () => void;
}) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, initial[f.key] ?? (f.type === 'select' ? f.options?.[0]?.value ?? '' : '')])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string, x: string) => setV((p) => ({ ...p, [k]: x }));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await onSubmit(v); onClose(); } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  const id = (k: string) => `fm-${k}`;
  return (
    <Modal open onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="form-modal" loading={busy}>{submitLabel}</Button></>}>
      <form id="form-modal" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        {fields.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={id(f.key)} hint={f.hint}>
            {f.type === 'textarea' ? <Textarea id={id(f.key)} rows={3} value={v[f.key]} required={f.required} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
              : f.type === 'select' ? <Select id={id(f.key)} value={v[f.key]} onChange={(e) => set(f.key, e.target.value)}>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
              : <Input id={id(f.key)} type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'} inputMode={f.type === 'money' ? 'decimal' : undefined} step={f.type === 'number' ? 'any' : undefined}
                  value={v[f.key]} required={f.required} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />}
          </Field>
        ))}
      </form>
    </Modal>
  );
}

/** Refreshes every query whose key starts with `scope` after a change. */
export function useRefresh(scope: string) {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: [scope] }); };
}

/** Empty strings become undefined so optional fields are left out of the request. */
export const opt = (s: string | undefined) => (s && s.trim() ? s.trim() : undefined);

export interface Kid { id: string; firstName: string; lastName: string; className?: string; sectionName?: string }

/** Search box that lists matching students; calls onPick with the chosen one. */
export function StudentFind({ onPick, label = 'Find a student' }: { onPick: (k: Kid) => void; label?: string }) {
  const [text, setText] = useState('');
  const dq = useDebounced(text, 300);
  const found = useApi<{ items: Kid[] }>(['find-student', dq], dq.length >= 2 ? '/students' : null, { q: dq, pageSize: 6 });
  return (
    <div className="col gap-8">
      <div className="input-icon"><Search /><Input placeholder="Name or admission no." value={text} onChange={(e) => setText(e.target.value)} aria-label={label} /></div>
      {found.data?.items.map((s) => (
        <button key={s.id} type="button" className="m-item" onClick={() => { onPick(s); setText(''); }}>
          <Avatar name={fullName(s)} /><span className="grow"><span className="t">{fullName(s)}</span><span className="s"> {s.className}-{s.sectionName}</span></span>
        </button>
      ))}
    </div>
  );
}
