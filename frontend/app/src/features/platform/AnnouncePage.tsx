import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { Alert, Button, Card, Field, Input, Segmented, Textarea, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

export default function AnnouncePage() {
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const schools = useApi<{ id: string; name: string; status: string }[]>(['platform-schools', ''], '/platform/schools');
  const [f, setF] = useState({ title: '', body: '', audience: 'admins' as 'admins' | 'staff' });
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const active = (schools.data ?? []).filter((s) => s.status === 'active');

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const to = picked.length ? `${picked.length} school(s)` : `all ${active.length} active schools`;
    if (!(await ask({ title: 'Send this announcement?', body: `${f.audience === 'admins' ? 'School admins' : 'All staff'} of ${to} get it as a notification. It cannot be taken back.`, confirm: 'Send' }))) return;
    setBusy(true); setErr(null);
    try {
      const r = await api<{ schools: number; people: number }>('/platform/announcements', { body: { ...f, schoolIds: picked } });
      toast.ok(`Sent to ${r.people} people in ${r.schools} school(s)`);
      setF({ ...f, title: '', body: '' });
    } catch (e2) { setErr(errorMessage(e2)); }
    setBusy(false);
  };

  return (
    <Page title="Announcements" sub="A notification to school staff, for example about maintenance. Parents and students never get these.">
      <div className="grid grid-2">
        <Card title="Write">
          <form className="col gap-12" onSubmit={send}>
            {err && <Alert tone="bad">{err}</Alert>}
            <Field label="Title" htmlFor="an-title"><Input id="an-title" required minLength={3} maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Message" htmlFor="an-body" hint={`${f.body.length} / 500`}><Textarea id="an-body" required minLength={3} maxLength={500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
            <Field label="Who gets it"><Segmented ariaLabel="Who gets it" value={f.audience} onChange={(audience) => setF({ ...f, audience })} items={[{ value: 'admins', label: 'School admins' }, { value: 'staff', label: 'All staff' }]} /></Field>
            <Button type="submit" variant="primary" icon={<Send />} loading={busy} style={{ alignSelf: 'flex-start' }}>Send</Button>
          </form>
        </Card>
        <Card title="Schools" actions={picked.length > 0 ? <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button> : undefined}>
          <div className="small muted" style={{ marginBottom: 8 }}>{picked.length ? `${picked.length} chosen` : 'None chosen, so every active school gets it.'}</div>
          <div className="col" style={{ maxHeight: 320, overflow: 'auto' }}>
            {active.map((s) => (
              <label key={s.id} className="check"><input type="checkbox" checked={picked.includes(s.id)} onChange={() => setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]))} />{s.name}</label>
            ))}
          </div>
        </Card>
      </div>
      {dialog}
    </Page>
  );
}
