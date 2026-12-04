import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trophy } from 'lucide-react';
import { useApi } from '@/lib/query';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { fmtDate, fullName, todayLocal } from '@/lib/format';
import { Alert, Avatar, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Segmented, Select, SkeletonList, errorMessage, useToast } from '@/ui';
import { Page } from '@/layout/Shell';

type Tab = 'houses' | 'clubs' | 'fixtures' | 'wins';
interface Kid { id: string; firstName: string; lastName: string; className?: string; sectionName?: string }

export default function SportsPage() {
  const [tab, setTab] = useState<Tab>('houses');
  return (
    <Page title="Sports & activities">
      <div className="col gap-12">
        <div className="row-wrap"><Segmented value={tab} onChange={setTab} ariaLabel="Section" items={[{ value: 'houses', label: 'Houses' }, { value: 'clubs', label: 'Clubs' }, { value: 'fixtures', label: 'Fixtures' }, { value: 'wins', label: 'Achievements' }]} /></div>
        {tab === 'houses' ? <Houses /> : tab === 'clubs' ? <Clubs /> : tab === 'wins' ? <Wins /> : <Fixtures />}
      </div>
    </Page>
  );
}

/** Search box that lists matching students; calls onPick with the chosen one. */
function StudentFind({ onPick, label = 'Find a student' }: { onPick: (k: Kid) => void; label?: string }) {
  const [text, setText] = useState('');
  const dq = useDebounced(text, 300);
  const found = useApi<{ items: Kid[] }>(['sports', 'find', dq], dq.length >= 2 ? '/students' : null, { q: dq, pageSize: 6 });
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

const REASONS = [{ label: '1st in event', pts: 25 }, { label: '2nd in event', pts: 15 }, { label: 'Participation', pts: 5 }, { label: 'Sportsmanship', pts: 10 }];

function Houses() {
  const qc = useQueryClient();
  const toast = useToast();
  const [kid, setKid] = useState<Kid | null>(null);
  const [reason, setReason] = useState(REASONS[0]!);
  const [event, setEvent] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const houses = useApi<{ id: string; name: string; color: string; points: number; members: number }[]>(['sports', 'houses'], '/sports/houses', undefined, { staleTime: 0 });
  const mine = useApi<{ house: { houseId: string; name: string } | null; pointsAdded: number }>(['sports', 'kid-house', kid?.id], kid ? `/sports/students/${kid.id}/house` : null, undefined, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sports'] }); };

  const setHouse = async (houseId: string) => {
    if (!kid) return;
    try { await api(`/sports/students/${kid.id}/house`, { method: 'PUT', body: { houseId } }); toast.ok('House set'); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  const award = async () => {
    if (!kid) return;
    setBusy(true);
    try {
      const r = await api<{ house: string; houseTotal: number }>('/sports/points', { body: { studentId: kid.id, points: reason.pts, reason: reason.label, event } });
      toast.ok(`+${reason.pts} to ${r.house} — now ${r.houseTotal}`);
    } catch (e) { toast.error(e); } finally { setBusy(false); refresh(); }
  };

  const max = Math.max(1, ...(houses.data ?? []).map((h) => h.points));
  return (
    <div className="col gap-12">
      <Card title="House leaderboard" actions={<Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>Add house</Button>}>
        {houses.error && !houses.data ? <ErrorState error={houses.error} onRetry={() => houses.refetch()} /> : !houses.data ? <SkeletonList rows={3} />
          : houses.data.length === 0 ? <Empty icon={<Trophy />} title="No houses yet">Add the houses first, then put students in them.</Empty>
          : houses.data.map((h, i) => (
            <div key={h.id} style={{ display: 'grid', gridTemplateColumns: '24px 90px 1fr 60px', gap: 8, alignItems: 'center', padding: '6px 0' }}>
              <span className="muted">{i + 1}</span><span>{h.name}</span>
              <span style={{ background: 'var(--surface-2, #eee)', borderRadius: 6, height: 10 }}><span style={{ display: 'block', width: `${(100 * h.points) / max}%`, height: 10, borderRadius: 6, background: h.color }} /></span>
              <b style={{ textAlign: 'right' }}>{h.points.toLocaleString('en-IN')}</b>
            </div>
          ))}
      </Card>
      <Card title="Award points">
        <div className="col gap-12">
          {kid ? <div className="row"><Avatar name={fullName(kid)} /><span className="grow"><b>{fullName(kid)}</b>{mine.data?.house && <span className="muted"> · {mine.data.house.name} · {mine.data.pointsAdded} pts added</span>}</span><Button size="sm" onClick={() => setKid(null)}>Change</Button></div>
            : <StudentFind onPick={setKid} />}
          {kid && mine.data && !mine.data.house && (
            <Alert tone="warn" title="Not in a house yet">
              <Select aria-label="Choose house" value="" onChange={(e) => e.target.value && void setHouse(e.target.value)}>
                <option value="">Choose a house…</option>{houses.data?.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </Select>
            </Alert>
          )}
          {kid && mine.data?.house && (
            <>
              <Segmented value={reason.label} onChange={(v) => setReason(REASONS.find((r) => r.label === v)!)} ariaLabel="Reason" items={REASONS.map((r) => ({ value: r.label, label: `${r.label} +${r.pts}` }))} />
              <Field label="Event" htmlFor="sp-event"><Input id="sp-event" value={event} maxLength={120} onChange={(e) => setEvent(e.target.value)} placeholder="Inter-house chess · final" /></Field>
              <Button variant="primary" loading={busy} onClick={award}>Award +{reason.pts} to {mine.data.house.name}</Button>
            </>
          )}
        </div>
      </Card>
      {adding && <HouseForm onClose={() => setAdding(false)} onDone={refresh} />}
    </div>
  );
}

function HouseForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#2d5bff');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/sports/houses', { body: { name, color } }); onDone(); onClose(); } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add house" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="house-form" loading={busy}>Add</Button></>}>
      <form id="house-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Name" htmlFor="h-name"><Input id="h-name" value={name} required minLength={2} maxLength={40} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Colour" htmlFor="h-color"><Input id="h-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

const MARKS = ['P', 'A', 'L'] as const;

function Clubs() {
  const qc = useQueryClient();
  const toast = useToast();
  const [clubId, setClubId] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [marks, setMarks] = useState<Record<string, 'P' | 'A' | 'L'>>({});
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const clubs = useApi<{ id: string; name: string; venue: string; schedule: string; members: number }[]>(['sports', 'clubs'], '/sports/clubs', undefined, { staleTime: 0 });
  const active = clubId || clubs.data?.[0]?.id || '';
  const roll = useApi<{ members: (Kid & { status: 'P' | 'A' | 'L' | null })[]; seasonPercent: number | null }>(['sports', 'club', active, date], active ? `/sports/clubs/${active}/attendance` : null, { date }, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sports'] }); };
  const status = (m: { id: string; status: 'P' | 'A' | 'L' | null }) => marks[m.id] ?? m.status;

  const save = async () => {
    const list = (roll.data?.members ?? []).map((m) => ({ studentId: m.id, status: status(m) })).filter((m): m is { studentId: string; status: 'P' | 'A' | 'L' } => !!m.status);
    setBusy(true);
    try { const r = await api<{ present: number }>(`/sports/clubs/${active}/attendance`, { method: 'PUT', body: { date, marks: list } }); toast.ok(`Saved · ${r.present} present`); setMarks({}); } catch (e) { toast.error(e); } finally { setBusy(false); refresh(); }
  };
  const addMember = async (k: Kid) => {
    try { await api(`/sports/clubs/${active}/members`, { body: { studentId: k.id } }); toast.ok(`${k.firstName} added`); } catch (e) { toast.error(e); } finally { refresh(); }
  };

  if (clubs.error && !clubs.data) return <ErrorState error={clubs.error} onRetry={() => clubs.refetch()} />;
  if (!clubs.data) return <SkeletonList />;
  return (
    <div className="col gap-12">
      <div className="row">
        <Select className="grow" aria-label="Club" value={active} onChange={(e) => { setClubId(e.target.value); setMarks({}); }}>
          {clubs.data.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.members})</option>)}
        </Select>
        <Button icon={<Plus />} onClick={() => setAdding(true)}>New club</Button>
      </div>
      {!active ? <Empty icon={<Trophy />} title="No clubs yet">Start a club, add members and mark attendance each session.</Empty> : (
        <>
          <Field label="Session date" htmlFor="c-date"><Input id="c-date" type="date" value={date} max={todayLocal()} onChange={(e) => { setDate(e.target.value); setMarks({}); }} /></Field>
          <Card title={roll.data?.seasonPercent != null ? `Season attendance ${roll.data.seasonPercent}%` : 'Members'} pad={false}>
            {!roll.data ? <SkeletonList rows={3} /> : roll.data.members.length === 0 ? <Empty title="No members">Add a student below.</Empty> : roll.data.members.map((m) => (
              <div key={m.id} className="m-item" style={{ cursor: 'default' }}>
                <Avatar name={fullName(m)} /><span className="grow t">{fullName(m)}</span>
                <Segmented value={status(m) ?? ''} ariaLabel={`Mark ${m.firstName}`} onChange={(v) => v && setMarks({ ...marks, [m.id]: v as 'P' | 'A' | 'L' })}
                  items={MARKS.map((s) => ({ value: s, label: s }))} />
              </div>
            ))}
          </Card>
          <Button variant="primary" loading={busy} disabled={!roll.data?.members.length} onClick={save}>Save attendance</Button>
          <Card title="Add a member"><StudentFind onPick={addMember} /></Card>
        </>
      )}
      {adding && <ClubForm onClose={() => setAdding(false)} onDone={(id) => { setClubId(id); refresh(); }} />}
    </div>
  );
}

function ClubForm({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: '', venue: '', schedule: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { const c = await api<{ id: string }>('/sports/clubs', { body: f }); onDone(c.id); onClose(); } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="New club" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="club-form" loading={busy}>Start club</Button></>}>
      <form id="club-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Name" htmlFor="cl-name"><Input id="cl-name" value={f.name} required minLength={2} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Venue" htmlFor="cl-venue"><Input id="cl-venue" value={f.venue} maxLength={60} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
          <Field label="When" htmlFor="cl-when"><Input id="cl-when" value={f.schedule} maxLength={60} placeholder="Wed 3:30" onChange={(e) => setF({ ...f, schedule: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}

interface Fixture { id: string; title: string; kind: string; onDate: string; venue: string; opponent: string; result: string | null }

function Fixtures() {
  const qc = useQueryClient();
  const toast = useToast();
  const [when, setWhen] = useState<'upcoming' | 'results'>('upcoming');
  const [adding, setAdding] = useState(false);
  const q = useApi<Fixture[]>(['sports', 'fixtures', when], '/sports/fixtures', { when }, { staleTime: 0 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['sports'] }); };
  const record = async (f: Fixture) => {
    const result = window.prompt(`Result of ${f.title}`, f.result ?? '');
    if (!result?.trim()) return;
    try { await api(`/sports/fixtures/${f.id}/result`, { method: 'PUT', body: { result: result.trim() } }); toast.ok('Result saved'); } catch (e) { toast.error(e); } finally { refresh(); }
  };
  return (
    <div className="col gap-12">
      <div className="row"><Segmented value={when} onChange={setWhen} ariaLabel="Fixtures" items={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'results', label: 'Results' }]} /><span className="grow" /><Button icon={<Plus />} onClick={() => setAdding(true)}>Add</Button></div>
      <Card pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList />
          : q.data.length === 0 ? <Empty icon={<Trophy />} title={when === 'upcoming' ? 'Nothing coming up' : 'No results yet'} />
          : q.data.map((f) => (
            <div key={f.id} className="m-item" style={{ cursor: 'default', flexWrap: 'wrap' }}>
              <span className="m-icon"><Trophy /></span>
              <div className="grow"><div className="t">{f.title}</div><div className="s">{[fmtDate(f.onDate), f.opponent && `vs ${f.opponent}`, f.venue].filter(Boolean).join(' · ')}</div></div>
              {f.result ? <Badge tone="ok">{f.result}</Badge> : <Button size="sm" onClick={() => record(f)}>Add result</Button>}
            </div>
          ))}
      </Card>
      {adding && <FixtureForm onClose={() => setAdding(false)} onDone={refresh} />}
    </div>
  );
}

function FixtureForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: '', onDate: todayLocal(), venue: '', opponent: '', kind: 'match' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('/sports/fixtures', { body: f }); onDone(); onClose(); } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="Add fixture" footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" type="submit" form="fx-form" loading={busy}>Add</Button></>}>
      <form id="fx-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        <Field label="Title" htmlFor="f-title"><Input id="f-title" value={f.title} required minLength={2} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Date" htmlFor="f-date"><Input id="f-date" type="date" value={f.onDate} required onChange={(e) => setF({ ...f, onDate: e.target.value })} /></Field>
          <Field label="Type" htmlFor="f-kind"><Select id="f-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="match">Match</option><option value="event">Event</option></Select></Field>
          <Field label="Opponent" htmlFor="f-opp"><Input id="f-opp" value={f.opponent} maxLength={80} onChange={(e) => setF({ ...f, opponent: e.target.value })} /></Field>
          <Field label="Venue" htmlFor="f-venue"><Input id="f-venue" value={f.venue} maxLength={80} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
}

const LEVELS = [
  { value: 'school', label: 'School' }, { value: 'inter_school', label: 'Inter-school' }, { value: 'district', label: 'District' },
  { value: 'state', label: 'State' }, { value: 'national', label: 'National' }, { value: 'international', label: 'International' },
];

function Wins() {
  const toast = useToast();
  const qc = useQueryClient();
  const [kid, setKid] = useState<Kid | null>(null);
  const [f, setF] = useState({ title: '', level: 'school', position: '', points: '0' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const q = useApi<{ items: { id: string; title: string; level: string; position: string; onDate: string; firstName: string; lastName: string }[] }>(['sports', 'wins'], '/sports/achievements', undefined, { staleTime: 0 });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!kid) { setErr('Pick a student first.'); return; }
    setBusy(true); setErr(null);
    try {
      await api('/sports/achievements', { body: { studentId: kid.id, title: f.title, level: f.level, position: f.position, housePoints: Number(f.points) || 0 } });
      toast.ok(`Recorded for ${kid.firstName}; the parent is told`);
      setKid(null); setF({ title: '', level: 'school', position: '', points: '0' });
      void qc.invalidateQueries({ queryKey: ['sports'] });
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <div className="col gap-12">
      <Card title="Record an achievement">
        <form className="col gap-12" onSubmit={submit}>
          {err && <Alert tone="bad">{err}</Alert>}
          {kid ? <div className="row"><b className="grow">{fullName(kid)}</b><Button size="sm" type="button" onClick={() => setKid(null)}>Change</Button></div> : <StudentFind onPick={setKid} />}
          <Field label="What was won" htmlFor="w-title"><Input id="w-title" value={f.title} required minLength={2} maxLength={120} placeholder="e.g. District chess championship" onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <div className="form-grid">
            <Field label="Level" htmlFor="w-level"><Select id="w-level" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</Select></Field>
            <Field label="Position" htmlFor="w-pos"><Input id="w-pos" value={f.position} maxLength={40} placeholder="1st, Gold, Participant" onChange={(e) => setF({ ...f, position: e.target.value })} /></Field>
            <Field label="House points (0 for none)" htmlFor="w-pts"><Input id="w-pts" type="number" min={0} max={100} value={f.points} onChange={(e) => setF({ ...f, points: e.target.value })} /></Field>
          </div>
          <div><Button variant="primary" type="submit" loading={busy}>Save</Button></div>
        </form>
      </Card>
      <Card title="Recent" pad={false}>
        {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={3} />
          : q.data.items.length === 0 ? <Empty icon={<Trophy />} title="No achievements yet" />
          : q.data.items.map((a) => (
            <div key={a.id} className="m-item" style={{ cursor: 'default' }}>
              <span className="m-icon"><Trophy /></span>
              <div className="grow"><div className="t">{a.title}</div><div className="s">{fullName(a)} · {fmtDate(a.onDate, 'short')}</div></div>
              <div className="row-wrap" style={{ gap: 6 }}>{a.position && <Badge tone="ok">{a.position}</Badge>}<Badge>{LEVELS.find((l) => l.value === a.level)?.label ?? a.level}</Badge></div>
            </div>
          ))}
      </Card>
    </div>
  );
}
