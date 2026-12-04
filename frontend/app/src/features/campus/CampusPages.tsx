import { useState } from 'react';
import { Plus, ScanLine, ShieldAlert } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { fmtDate, fmtTime, fullName, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Segmented, Select, SkeletonList, Stat, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { FormModal, StudentFind, opt, useRefresh, type Kid } from '../kit';

/* ───────── Security patrol ───────── */

export function PatrolPage() {
  const toast = useToast();
  const refresh = useRefresh('patrol');
  const [round, setRound] = useState(1);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ id: string; name: string } | null>(null);
  const q = useApi<{ round: number; done: number; total: number; items: { id: string; name: string; scannedAt: string | null }[] }>(
    ['patrol', round], '/security/patrol', { round }, { staleTime: 0 });
  const scan = async (checkpointId: string) => {
    try { await api('/security/patrol/scan', { body: { checkpointId, round } }); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  return (
    <Page title="Security patrol">
      <div className="col gap-12">
        <div className="row">
          <Field label="Round" htmlFor="pt-round">
            <Select id="pt-round" value={String(round)} onChange={(e) => setRound(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>Round {n}</option>)}
            </Select>
          </Field>
          <Button icon={<Plus />} onClick={() => setAdding(true)}>Add checkpoint</Button>
        </div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
          <>
            <Stat label="Checkpoints scanned" value={`${q.data.done} of ${q.data.total}`} />
            <Card pad={false}>
              {q.data.items.length === 0 ? <Empty icon={<ScanLine />} title="No checkpoints yet" /> : q.data.items.map((c) => (
                <div key={c.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                  <div className="grow"><div className="t">{c.name}</div><div className="s">{c.scannedAt ? `Scanned ${fmtTime(c.scannedAt)}` : 'Not scanned yet'}</div></div>
                  <Button size="sm" onClick={() => setNote({ id: c.id, name: c.name })}>Note</Button>
                  {c.scannedAt ? <Badge tone="ok">Done</Badge> : <Button size="sm" variant="primary" onClick={() => scan(c.id)}>Scan</Button>}
                </div>
              ))}
            </Card>
          </>
        )}
        {adding && <FormModal title="Add checkpoint" onClose={() => setAdding(false)} fields={[{ key: 'name', label: 'Name', required: true, placeholder: 'Main gate' }]}
          onSubmit={async (v) => { await api('/security/patrol/checkpoints', { body: { name: v.name } }); refresh(); }} />}
        {note && <FormModal title={`Note at ${note.name}`} onClose={() => setNote(null)} submitLabel="Raise ticket"
          fields={[{ key: 'text', label: 'What did you see?', type: 'textarea', required: true, placeholder: 'Tap leaking near the block B stairs' }]}
          onSubmit={async (v) => { await api('/security/patrol/notes', { body: { checkpointId: note.id, text: v.text } }); toast.ok('A maintenance ticket was raised'); }} />}
      </div>
    </Page>
  );
}

/* ───────── Hostel ───────── */

type HTab = 'rooms' | 'mess' | 'visitors';

export function HostelPage() {
  const [tab, setTab] = useState<HTab>('rooms');
  return (
    <Page title="Hostel">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={[{ value: 'rooms', label: 'Rooms' }, { value: 'mess', label: 'Mess' }, { value: 'visitors', label: 'Visitors' }]} /></div>
        {tab === 'rooms' ? <Rooms /> : tab === 'mess' ? <Mess /> : <Visitors />}
      </div>
    </Page>
  );
}

interface Room { id: string; name: string; beds: number; free: number; occupants: { studentId: string; firstName: string; lastName: string }[] }

function Rooms() {
  const toast = useToast();
  const refresh = useRefresh('hostel');
  const [adding, setAdding] = useState(false);
  const [kid, setKid] = useState<Kid | null>(null);
  const q = useApi<{ beds: number; occupied: number; free: number; items: Room[] }>(['hostel', 'rooms'], '/hostel/rooms', undefined, { staleTime: 0 });
  const put = async (roomId: string) => {
    if (!kid) return;
    try { await api(`/hostel/students/${kid.id}/room`, { method: 'PUT', body: { roomId } }); toast.ok(`${fullName(kid)} has a bed. The parent is told.`); setKid(null); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  return (
    <>
      <div className="grid-3"><Stat label="Beds" value={q.data.beds} /><Stat label="Occupied" value={q.data.occupied} /><Stat label="Free" value={q.data.free} /></div>
      <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Add room</Button></div>
      <Card title="Give a student a bed">
        {kid ? <div className="row"><b>{fullName(kid)}</b><Button size="sm" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}
      </Card>
      {q.data.items.length === 0 ? <Empty title="No rooms yet" /> : q.data.items.map((r) => (
        <Card key={r.id} title={`Room ${r.name}`} actions={<Badge tone={r.free ? 'ok' : 'warn'}>{r.free} free of {r.beds}</Badge>}>
          {r.occupants.length === 0 ? <div className="s">Empty</div> : r.occupants.map((o) => <div key={o.studentId} className="s">{o.firstName} {o.lastName}</div>)}
          {kid && r.free > 0 && <div className="mt-4"><Button size="sm" variant="primary" onClick={() => put(r.id)}>Put {kid.firstName} here</Button></div>}
        </Card>
      ))}
      {adding && <FormModal title="Add room" onClose={() => setAdding(false)}
        fields={[{ key: 'name', label: 'Room', required: true, placeholder: 'A-101' }, { key: 'beds', label: 'Beds', type: 'number', required: true }]}
        onSubmit={async (v) => { await api('/hostel/rooms', { body: { name: v.name, beds: Number(v.beds) } }); refresh(); }} />}
    </>
  );
}

function Mess() {
  const toast = useToast();
  const refresh = useRefresh('hostel');
  const [modal, setModal] = useState<'menu' | 'skip' | null>(null);
  const q = useApi<{ date: string; menu: { meal: string; items: string | null }[]; dinner: { residents: number; skipped: number; outpass: number; sick: number; toCook: number } }>(
    ['hostel', 'mess'], '/hostel/mess', undefined, { staleTime: 0 });
  const [kid, setKid] = useState<Kid | null>(null);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList />;
  const d = q.data.dinner;
  return (
    <>
      <Stat label="Cook dinner for" value={d.toCook} />
      <div className="s">{d.residents} residents · {d.skipped} skipping · {d.outpass} out-pass · {d.sick} sick bay</div>
      <div className="row"><Button onClick={() => setModal('menu')}>Set menu</Button><Button onClick={() => setModal('skip')}>Mark a skip</Button></div>
      <Card title={`Menu · ${fmtDate(q.data.date, 'short')}`} pad={false}>
        {q.data.menu.map((m) => <div key={m.meal} className="m-item" style={{ cursor: 'default' }}><div className="grow"><div className="t" style={{ textTransform: 'capitalize' }}>{m.meal}</div><div className="s">{m.items ?? 'Not set'}</div></div></div>)}
      </Card>
      {modal === 'menu' && <FormModal title="Set menu" onClose={() => setModal(null)}
        fields={[{ key: 'meal', label: 'Meal', type: 'select', options: ['breakfast', 'lunch', 'dinner'].map((m) => ({ value: m, label: m })) }, { key: 'items', label: 'Items', required: true }]}
        onSubmit={async (v) => { await api('/hostel/mess/menu', { method: 'PUT', body: { date: q.data!.date, meal: v.meal, items: v.items } }); refresh(); }} />}
      {modal === 'skip' && (
        kid ? <FormModal title={`${fullName(kid)} will not eat dinner`} onClose={() => { setModal(null); setKid(null); }}
          fields={[{ key: 'reason', label: 'Reason', type: 'select', options: [{ value: 'skip', label: 'Skipping' }, { value: 'outpass', label: 'Out-pass' }, { value: 'sick', label: 'Sick bay' }] }]}
          onSubmit={async (v) => { await api('/hostel/mess/skips', { body: { studentId: kid.id, date: q.data!.date, meal: 'dinner', reason: v.reason } }); toast.ok('Saved'); setKid(null); refresh(); }} />
          : null
      )}
      {modal === 'skip' && !kid && <Card title="Pick the student"><StudentFind onPick={setKid} /></Card>}
    </>
  );
}

interface Visit { id: string; visitorName: string; relation: string; approved: boolean; decision: string; inAt: string; outAt: string | null; firstName: string; lastName: string }

function Visitors() {
  const toast = useToast();
  const refresh = useRefresh('hostel');
  const [kid, setKid] = useState<Kid | null>(null);
  const [modal, setModal] = useState<'visit' | 'approve' | null>(null);
  const q = useApi<{ today: number; insideNow: number; flagged: number; items: Visit[] }>(['hostel', 'visits'], '/hostel/visits', undefined, { staleTime: 0 });
  const act = async (id: string, what: 'allow' | 'out') => {
    try { await api(`/hostel/visits/${id}/${what}`, { method: 'POST' }); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  return (
    <>
      <Card title="Student">
        {kid ? <div className="row"><b>{fullName(kid)}</b><Button size="sm" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}
        {kid && <div className="row mt-4"><Button variant="primary" onClick={() => setModal('visit')}>Visitor arrived</Button><Button onClick={() => setModal('approve')}>Add to approved list</Button></div>}
      </Card>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : (
        <>
          <div className="grid-3"><Stat label="Today" value={q.data.today} /><Stat label="Inside now" value={q.data.insideNow} /><Stat label="Held" value={q.data.flagged} /></div>
          <Card pad={false}>
            {q.data.items.length === 0 ? <Empty icon={<ShieldAlert />} title="No visitors today" /> : q.data.items.map((v) => (
              <div key={v.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow"><div className="t">{v.visitorName} <span className="muted">· {v.relation || 'visitor'}</span></div><div className="s">for {v.firstName} {v.lastName} · {fmtTime(v.inAt)}{v.outAt ? ` – ${fmtTime(v.outAt)}` : ''}</div></div>
                {v.decision === 'denied' && !v.outAt ? <><Badge tone="bad">Not on list</Badge><Button size="sm" variant="primary" onClick={() => act(v.id, 'allow')}>Parent confirmed · allow</Button></>
                  : v.decision === 'allowed' && !v.outAt ? <Button size="sm" onClick={() => act(v.id, 'out')}>Mark out</Button>
                    : <Badge tone={v.decision === 'allowed' ? 'ok' : 'bad'}>{v.decision === 'allowed' ? 'Left' : 'Refused'}</Badge>}
              </div>
            ))}
          </Card>
        </>
      )}
      {kid && modal === 'visit' && <FormModal title="Visitor arrived" onClose={() => setModal(null)}
        fields={[{ key: 'visitorName', label: 'Visitor name', required: true }, { key: 'relation', label: 'Relation' }]}
        onSubmit={async (v) => {
          const r = await api<{ approved: boolean }>('/hostel/visits', { body: { studentId: kid.id, visitorName: v.visitorName, relation: v.relation } });
          if (!r.approved) toast.error(new Error('Not on the approved list. Call the parent before letting them in.'));
          refresh();
        }} />}
      {kid && modal === 'approve' && <FormModal title="Approved visitor" onClose={() => setModal(null)}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'relation', label: 'Relation', required: true }]}
        onSubmit={async (v) => { await api('/hostel/approved-visitors', { body: { studentId: kid.id, name: v.name, relation: v.relation } }); toast.ok('Added'); }} />}
    </>
  );
}

/* ───────── Health camp ───────── */

interface Camp { id: string; name: string; campOn: string; doctor: string; screened: number; referrals: number }

export function HealthPage() {
  const toast = useToast();
  const refresh = useRefresh('health');
  const [adding, setAdding] = useState(false);
  const [camp, setCamp] = useState<Camp | null>(null);
  const [kid, setKid] = useState<Kid | null>(null);
  const [last, setLast] = useState<{ bmi: number; referral: boolean } | null>(null);
  const q = useApi<Camp[]>(['health', 'camps'], '/health/camps', undefined, { staleTime: 0 });
  return (
    <Page title="Health camp">
      <div className="col gap-12">
        <div className="row"><Button icon={<Plus />} onClick={() => setAdding(true)}>Plan a camp</Button></div>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty title="No camps yet" /> : q.data.map((c) => (
          <Card key={c.id} title={c.name} actions={<Button size="sm" variant={camp?.id === c.id ? 'primary' : undefined} onClick={() => { setCamp(c); setKid(null); setLast(null); }}>Enter check-ups</Button>}>
            <div className="s">{fmtDate(c.campOn, 'short')}{c.doctor ? ` · Dr ${c.doctor}` : ''} · {c.screened} screened · {c.referrals} referred</div>
          </Card>
        ))}
        {camp && (
          <Card title={`Check-up · ${camp.name}`}>
            {last && <Alert tone={last.referral ? 'warn' : 'ok'} title={`BMI ${last.bmi}`}>{last.referral ? 'Needs a referral (vision or dental).' : 'No referral needed.'}</Alert>}
            {kid ? <div className="row"><b>{fullName(kid)}</b><Button size="sm" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}
          </Card>
        )}
        {adding && <FormModal title="Plan a camp" onClose={() => setAdding(false)}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'campOn', label: 'Date', type: 'date', required: true }, { key: 'doctor', label: 'Doctor' }]}
          initial={{ campOn: todayLocal() }}
          onSubmit={async (v) => { await api('/health/camps', { body: { name: v.name, campOn: v.campOn, doctor: v.doctor } }); refresh(); }} />}
        {camp && kid && <FormModal title={`Check-up · ${fullName(kid)}`} onClose={() => setKid(null)}
          fields={[
            { key: 'heightCm', label: 'Height (cm)', type: 'number', required: true }, { key: 'weightKg', label: 'Weight (kg)', type: 'number', required: true },
            { key: 'visionL', label: 'Vision, left eye', placeholder: '6/6' }, { key: 'visionR', label: 'Vision, right eye', placeholder: '6/6' }, { key: 'dental', label: 'Dental', placeholder: 'Normal' },
          ]}
          onSubmit={async (v) => {
            const r = await api<{ bmi: number; referral: boolean }>(`/health/camps/${camp.id}/screenings`, { method: 'PUT', body: {
              studentId: kid.id, heightCm: Number(v.heightCm), weightKg: Number(v.weightKg), visionL: opt(v.visionL) ?? '6/6', visionR: opt(v.visionR) ?? '6/6', dental: opt(v.dental) ?? 'Normal' } });
            setLast(r); toast.ok('Saved'); refresh();
          }} />}
      </div>
    </Page>
  );
}

/* ───────── Exam incidents ───────── */

interface Incident { id: string; examName: string; kind: string; statement: string; witness: string; status: string; decision: string | null; firstName: string; lastName: string }

export function IncidentsPage() {
  const toast = useToast();
  const refresh = useRefresh('incidents');
  const [kid, setKid] = useState<Kid | null>(null);
  const [report, setReport] = useState(false);
  const [deciding, setDeciding] = useState<Incident | null>(null);
  const q = useApi<Incident[]>(['incidents'], '/exams/incidents', undefined, { staleTime: 0 });
  return (
    <Page title="Exam incidents">
      <div className="col gap-12">
        <Alert tone="info" title="Parents are told only after the committee decides.">Report here; the committee records a decision, and then the family is notified.</Alert>
        <Card title="Report unfair means">
          {kid ? <div className="row"><b>{fullName(kid)}</b><Button size="sm" onClick={() => setKid(null)}>Change</Button><Button size="sm" variant="primary" onClick={() => setReport(true)}>Write report</Button></div> : <StudentFind onPick={setKid} />}
        </Card>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : q.data.length === 0 ? <Empty title="No incidents" /> : (
          <Card pad={false}>
            {q.data.map((i) => (
              <div key={i.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="grow"><div className="t">{i.firstName} {i.lastName} · {i.kind} · {i.examName}</div><div className="s">{i.statement}{i.decision ? ` — Decision: ${i.decision}` : ''}</div></div>
                {i.status === 'open' ? <Button size="sm" variant="primary" onClick={() => setDeciding(i)}>Decide</Button> : <Badge tone="ok">Decided</Badge>}
              </div>
            ))}
          </Card>
        )}
        {kid && report && <FormModal title={`Incident · ${fullName(kid)}`} onClose={() => setReport(false)}
          fields={[
            { key: 'examName', label: 'Exam', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: ['chit', 'copying', 'device', 'talking', 'impersonation'].map((k) => ({ value: k, label: k })) },
            { key: 'statement', label: 'What happened', type: 'textarea', required: true }, { key: 'witness', label: 'Witness' },
          ]}
          onSubmit={async (v) => { await api('/exams/incidents', { body: { studentId: kid.id, examName: v.examName, kind: v.kind, statement: v.statement, witness: v.witness } }); toast.ok('Reported. The parents are not told yet.'); setKid(null); refresh(); }} />}
        {deciding && <FormModal title="Committee decision" onClose={() => setDeciding(null)} submitLabel="Record and inform parents"
          fields={[{ key: 'decision', label: 'Decision', type: 'textarea', required: true }]}
          onSubmit={async (v) => { await api(`/exams/incidents/${deciding.id}/decide`, { body: { decision: v.decision } }); refresh(); }} />}
      </div>
    </Page>
  );
}
