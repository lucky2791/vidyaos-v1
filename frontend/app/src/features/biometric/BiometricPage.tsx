import { useState } from 'react';
import { Plus, ScanLine, Trash2 } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, SkeletonList, Textarea, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, useRefresh } from '../kit';

interface Device { id: string; serial: string; name: string; active: boolean; lockedIp: string | null; lastSeenAt: string | null; lastSeenIp: string | null }
interface Link { pin: string; name: string; admissionNo: string | null; sectionLabel: string | null }
interface Punch { id: string; pin: string; atTime: string; result: string; device: string; name: string | null; sectionLabel: string | null }

const RESULT: Record<string, { label: string; tone: string }> = {
  marked: { label: 'Marked', tone: 'ok' }, already: { label: 'Already marked', tone: '' }, unknown: { label: 'Number not linked', tone: 'warn' },
  holiday: { label: 'Holiday', tone: '' }, inactive: { label: 'Not active', tone: 'bad' }, old: { label: 'Check machine clock', tone: 'bad' },
};

/** One line per person: "501, ADM/2021/12" or "9001 teacher@school.in". */
export const parseLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => { const m = /^([^\s,;]+)[\s,;]+(.+)$/.exec(l); return m ? { pin: m[1]!, who: m[2]!.trim() } : { pin: l, who: '' }; });

export default function BiometricPage() {
  const toast = useToast();
  const refresh = useRefresh('biometric');
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<{ pin: string; who: string; reason: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const live = { staleTime: 0, refetchInterval: 20_000 };
  const setup = useApi<{ serverUrl: string }>(['biometric', 'setup'], '/biometric/setup');
  const devices = useApi<Device[]>(['biometric', 'devices'], '/biometric/devices', undefined, live);
  const links = useApi<Link[]>(['biometric', 'links'], '/biometric/links', undefined, { staleTime: 0 });
  const punches = useApi<{ date: string; items: Punch[] }>(['biometric', 'punches'], '/biometric/punches', undefined, live);

  const run = async (work: () => Promise<unknown>) => {
    try { await work(); } catch (e) { toast.error(e); } finally { refresh(); }
  };

  const link = async () => {
    const lines = parseLines(text);
    if (!lines.length) return;
    if (lines.some((l) => !l.who)) { toast.error(new Error('Each line needs the machine number and then the admission number, email or phone.')); return; }
    setBusy(true);
    await run(async () => {
      const r = await api<{ linked: number; problems: { pin: string; who: string; reason: string }[] }>('/biometric/links', { body: { lines } });
      setProblems(r.problems);
      setText(r.problems.map((p) => `${p.pin}, ${p.who}`).join('\n'));
      if (r.linked) toast.ok(`${r.linked} linked`);
    });
    setBusy(false);
  };

  const unknown = [...new Set((punches.data?.items ?? []).filter((p) => p.result === 'unknown').map((p) => p.pin))];

  return (
    <Page title="Attendance machines" sub="Card and fingerprint machines (eSSL, ZKTeco and others with push / ADMS)">
      <div className="col gap-12">
        <Alert tone="info" title="How to connect a machine">
          1. Add it here with its serial number. 2. On the machine, open Communication → Cloud server / ADMS and enter the address{' '}
          <b>{setup.data?.serverUrl ?? '…'}</b>. 3. Enrol each card or finger on the machine, then link its user number below.
          Fingerprints stay on the machine.
        </Alert>

        <Card title="Machines" pad={false} actions={<Button size="sm" variant="primary" icon={<Plus />} onClick={() => setAdding(true)}>Add machine</Button>}>
          {devices.error && !devices.data ? <ErrorState error={devices.error} onRetry={() => devices.refetch()} /> : !devices.data ? <SkeletonList rows={2} />
            : devices.data.length === 0 ? <Empty icon={<ScanLine />} title="No machine added yet" /> : devices.data.map((d) => (
              <div key={d.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow">
                  <div className="t">{d.name} <span className="muted small">· {d.serial}</span></div>
                  <div className="s">{d.lastSeenAt ? `Last heard ${timeAgo(d.lastSeenAt)} from ${d.lastSeenIp}` : 'Not heard from yet'}{d.lockedIp ? ` · locked to ${d.lockedIp}` : ''}</div>
                </div>
                {!d.active && <Badge tone="bad">Switched off</Badge>}
                <Button size="sm" disabled={!d.lockedIp && !d.lastSeenIp} onClick={() => run(() => api(`/biometric/devices/${d.id}`, { method: 'PUT', body: { lock: !d.lockedIp } }))}>{d.lockedIp ? 'Unlock network' : 'Lock to this network'}</Button>
                <Button size="sm" onClick={() => run(() => api(`/biometric/devices/${d.id}`, { method: 'PUT', body: { active: !d.active } }))}>{d.active ? 'Switch off' : 'Switch on'}</Button>
                <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Remove ${d.name}`} onClick={() => { if (window.confirm(`Remove ${d.name}? Its punch log is deleted; attendance already marked stays.`)) void run(() => api(`/biometric/devices/${d.id}`, { method: 'DELETE' })); }} />
              </div>
            ))}
        </Card>

        <Card title="Link machine numbers">
          <div className="col gap-8">
            {unknown.length > 0 && <Alert tone="warn">Punched today but not linked: {unknown.join(', ')}</Alert>}
            <Field label="One person per line: machine number, then admission number (student) or email / phone (staff)" htmlFor="bio-lines">
              <Textarea id="bio-lines" rows={4} value={text} placeholder={'501, ADM/2021/12\n9001, teacher@school.in'} onChange={(e) => setText(e.target.value)} />
            </Field>
            {problems.map((p) => <Alert key={`${p.pin}-${p.who}`} tone="bad">{p.pin}, {p.who}: {p.reason}</Alert>)}
            <div className="row"><Button variant="primary" loading={busy} disabled={!text.trim()} onClick={link}>Link</Button></div>
          </div>
        </Card>

        <LinkedList links={links.data} onRemove={(pin) => run(() => api(`/biometric/links/${pin}`, { method: 'DELETE' }))} />

        <Card title="Today's punches" pad={false}>
          {!punches.data ? <SkeletonList rows={3} /> : punches.data.items.length === 0 ? <Empty title="No punches yet today" /> : punches.data.items.map((p) => (
            <div key={p.id} className="m-item" style={{ cursor: 'default' }}>
              <div className="grow"><div className="t">{p.name ?? `Number ${p.pin}`}{p.sectionLabel ? ` · ${p.sectionLabel}` : ''}</div><div className="s">{p.atTime.slice(0, 5)} · {p.device}</div></div>
              <Badge tone={RESULT[p.result]?.tone}>{RESULT[p.result]?.label ?? p.result}</Badge>
            </div>
          ))}
        </Card>
      </div>

      {adding && <FormModal title="Add a machine" onClose={() => setAdding(false)} submitLabel="Add"
        fields={[{ key: 'name', label: 'Where is it?', required: true, placeholder: 'Main gate' }, { key: 'serial', label: 'Serial number', required: true, hint: 'Printed on the machine, also shown under System information.' }]}
        onSubmit={async (v) => { await api('/biometric/devices', { body: { name: v.name, serial: v.serial } }); refresh(); }} />}
    </Page>
  );
}

function LinkedList({ links, onRemove }: { links: Link[] | undefined; onRemove: (pin: string) => void }) {
  const [find, setFind] = useState('');
  if (!links?.length) return null;
  const q = find.trim().toLowerCase();
  const shown = links.filter((l) => !q || l.pin.includes(q) || l.name.toLowerCase().includes(q)).slice(0, 50);
  return (
    <Card title={`Linked (${links.length})`} pad={false}>
      <div style={{ padding: 12 }}><Input placeholder="Search by name or number" aria-label="Search linked people" value={find} onChange={(e) => setFind(e.target.value)} /></div>
      {shown.map((l) => (
        <div key={l.pin} className="m-item" style={{ cursor: 'default' }}>
          <div className="grow"><div className="t">{l.pin} · {l.name}</div><div className="s">{l.sectionLabel ? `${l.sectionLabel} · ${l.admissionNo}` : 'Staff'}</div></div>
          <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Unlink ${l.name}`} onClick={() => onRemove(l.pin)} />
        </div>
      ))}
    </Card>
  );
}
