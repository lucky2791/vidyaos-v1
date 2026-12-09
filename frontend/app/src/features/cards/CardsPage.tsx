import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Eye, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { Alert, Button, Card, Empty, ErrorState, Field, Input, SkeletonList, Tabs, Textarea, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { SectionSelect } from '../shared';
import { useRefresh } from '../kit';
import { toPhoto } from './photo';
import { ADMIT_CARD, ADMIT_SPOTS, CardCanvas, ID_CARD, ID_SPOTS, type Part, type Spot, type Spots } from './CardCanvas';

type Kind = 'student' | 'staff' | 'admit';
interface IdDesign { template: string; color: string; fields: string[]; photo: boolean; logo: boolean; qr: boolean; signLabel: string; layout: Spots | null }
interface AdmitDesign { color: string; perPage: 1 | 2; photo: boolean; logo: boolean; title: string; instructions: string[]; signLabels: string[]; invigilator: boolean; layout: Spots | null }
interface Designs { student: IdDesign; staff: IdDesign; admit: AdmitDesign }
interface Person { id: string; name: string; sub: string; rollNo: string | null; hasPhoto: boolean }

const TEMPLATES = [['classic', 'Colour top'], ['stripe', 'Side stripe'], ['portrait', 'Upright'], ['plain', 'Black & white']] as const;
const FIELDS = {
  student: [['class', 'Class'], ['rollNo', 'Roll number'], ['admissionNo', 'Admission number'], ['dob', 'Date of birth'], ['blood', 'Blood group'], ['parent', 'Parent name'], ['phone', 'Parent phone'], ['address', 'Address']],
  staff: [['designation', 'Post'], ['role', 'Role'], ['phone', 'Phone'], ['email', 'Email']],
} as const;

/** Opens a sample made with the design on screen, saved or not. */
async function preview(kind: Kind, design: object) {
  const win = window.open('', '_blank');
  try {
    const res = await api<Response>(`/cards/preview/${kind}`, { body: design, raw: true });
    const url = URL.createObjectURL(await res.blob());
    if (win) win.location.href = url;
    else window.location.href = url;
  } catch (e) {
    win?.close();
    throw e;
  }
}

export default function CardsPage() {
  const { can } = useAuth();
  const tabs = [
    ...(can('students.write') || can('settings.write') ? [{ value: 'student' as Kind, label: 'Student ID' }] : []),
    ...(can('users.write') || can('settings.write') ? [{ value: 'staff' as Kind, label: 'Staff ID' }] : []),
    ...(can('exams.manage') || can('settings.write') ? [{ value: 'admit' as Kind, label: 'Admit card' }] : []),
  ];
  const [tab, setTab] = useState<Kind>(tabs[0]?.value ?? 'student');
  const designs = useApi<Designs>(['cards', 'designs'], '/cards/designs', undefined, { staleTime: 0 });

  return (
    <Page title="ID & admit cards" sub="Choose how your school's cards look, add photos and print">
      <div className="col gap-12">
        <Tabs value={tab} onChange={setTab} items={tabs} />
        {designs.error && !designs.data ? <ErrorState error={designs.error} onRetry={() => designs.refetch()} />
          : !designs.data ? <SkeletonList rows={5} />
            : tab === 'admit' ? <AdmitEditor saved={designs.data.admit} />
              : <IdEditor key={tab} kind={tab} saved={designs.data[tab]} />}
        {tab === 'student' && can('students.write') && <StudentPhotos />}
        {tab === 'staff' && can('users.write') && <StaffPhotos />}
      </div>
    </Page>
  );
}

function useDesign<T extends object>(kind: Kind, saved: T) {
  const toast = useToast();
  const refresh = useRefresh('cards');
  const { can } = useAuth();
  const [design, setDesign] = useState<T>(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDesign(saved), [saved]);
  const set = (change: Partial<T>) => setDesign((d) => ({ ...d, ...change }));
  const save = async () => {
    setBusy(true);
    try { await api(`/cards/designs/${kind}`, { method: 'PUT', body: design }); toast.ok('Design saved'); refresh(); }
    catch (e) { toast.error(e); } finally { setBusy(false); }
  };
  const dirty = JSON.stringify(design) !== JSON.stringify(saved);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const editable = can('settings.write');
  const buttons = editable
    ? <div className="row-wrap">
      <Button icon={<Eye />} onClick={() => preview(kind, design).catch(toast.error)}>Preview</Button>
      <Button variant="primary" loading={busy} disabled={!dirty} onClick={save}>Save design</Button>
      {dirty && <span className="small muted">You have unsaved changes.</span>}
    </div>
    : <Alert tone="info">Only the school admin can change the design.</Alert>;
  return { design, set, buttons };
}

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="row gap-8 small"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>;
}

function Colour({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { me } = useAuth();
  const school = (me?.settings?.['branding.primary_color'] as string | undefined) ?? '#2D5BFF';
  return (
    <Field label="Colour" htmlFor="card-colour">
      <div className="row-wrap">
        <input id="card-colour" type="color" value={value || school} onChange={(e) => onChange(e.target.value)} style={{ width: 52, height: 36, border: 0, background: 'none', padding: 0 }} />
        {value ? <Button size="sm" variant="ghost" onClick={() => onChange('')}>Use school colour</Button> : <span className="small muted">School colour</span>}
      </div>
    </Field>
  );
}

function IdEditor({ kind, saved }: { kind: 'student' | 'staff'; saved: IdDesign }) {
  const { design, set, buttons } = useDesign(kind, saved);
  return (
    <Card title="Design">
      <div className="col gap-16">
        <IdPreview kind={kind} design={design} onChange={(layout) => set({ layout })} />
        <Field label="Layout">
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {TEMPLATES.map(([value, label]) => <button key={value} type="button" className="chip" aria-pressed={design.template === value} onClick={() => set({ template: value })}>{label}</button>)}
          </div>
        </Field>
        <Colour value={design.color} onChange={(color) => set({ color })} />
        <Field label="Show on the card">
          <div className="row-wrap gap-16">
            <Tick label="Photo" checked={design.photo} onChange={(photo) => set({ photo })} />
            <Tick label="School logo" checked={design.logo} onChange={(logo) => set({ logo })} />
            <Tick label="QR code" checked={design.qr} onChange={(qr) => set({ qr })} />
            {FIELDS[kind].map(([value, label]) => (
              <Tick key={value} label={label} checked={design.fields.includes(value)}
                onChange={(on) => set({ fields: FIELDS[kind].map(([v]) => v as string).filter((v) => (v === value ? on : design.fields.includes(v))) })} />
            ))}
          </div>
        </Field>
        <Field label="Name above the signature" htmlFor="card-sign" hint="Leave empty for no signature line.">
          <Input id="card-sign" maxLength={30} value={design.signLabel} onChange={(e) => set({ signLabel: e.target.value })} />
        </Field>
        {buttons}
      </div>
    </Card>
  );
}

const SAMPLE_FACTS: Record<string, [string, string]> = {
  class: ['Class', 'V - A'], rollNo: ['Roll no.', '12'], admissionNo: ['Adm. no.', 'ADM-0001'], dob: ['DOB', '14 Aug 2015'], blood: ['Blood', 'B+'],
  parent: ['Parent', 'Rakesh Sharma'], phone: ['Phone', '98XXXXXX10'], designation: ['Post', 'TGT Mathematics'], role: ['Role', 'Teacher'], email: ['Email', 'priya@school.in'],
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Moves one part, starting from where the printed card would have it. */
function moved(layout: Spots | null, defaults: Spots, id: string, spot: Spot): Spots {
  return { ...(layout ?? Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, { ...v }]))), [id]: spot };
}

function IdPreview({ kind, design, onChange }: { kind: 'student' | 'staff'; design: IdDesign; onChange: (layout: Spots | null) => void }) {
  const { me } = useAuth();
  const brand = design.color || (me?.settings?.['branding.primary_color'] as string | undefined) || '#2D5BFF';
  const school = me?.school?.name ?? 'Your school';
  const upright = design.template === 'portrait' && !design.layout;
  const canMove = !!me && me.permissions?.includes('settings.write') !== false;
  const band = design.template !== 'plain' && design.template !== 'stripe';
  const stripe = design.template === 'stripe';
  const plainCard = design.template === 'plain';
  const spots = design.layout ?? ID_SPOTS;
  const onBand = (s: Spot) => band && s.y * ID_CARD.h < 26;
  const S = 1.5;
  const pt = (n: number) => n * S;
  const shown = FIELDS[kind].filter(([v]) => design.fields.includes(v) && v !== 'address');
  const name = kind === 'staff' ? 'Priya Verma' : 'Aarav Sharma';
  const parts: Part[] = [
    ...(design.logo ? [{ id: 'logo', label: 'School logo', w: 22, h: 22, node: <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: '#fff', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: pt(7), fontWeight: 700, color: brand }}>{initials(school)}</div> }] : []),
    { id: 'school', label: 'School name', w: 190, h: 22, node: <><div style={{ fontSize: pt(10), fontWeight: 700, color: onBand(spots.school ?? ID_SPOTS.school!) ? '#fff' : '#111827' }}>{school}</div><div style={{ fontSize: pt(6.5), color: onBand(spots.school ?? ID_SPOTS.school!) ? '#fff' : '#6b7280' }}>{kind === 'staff' ? 'STAFF IDENTITY CARD' : 'IDENTITY CARD'}</div></> },
    ...(design.photo ? [{ id: 'photo', label: 'Photo', w: 56, h: 70, node: <div className="card-photo-box">Photo</div> }] : []),
    { id: 'name', label: 'Name', w: 170, h: 14, node: <div style={{ fontSize: pt(11), fontWeight: 700 }}>{name}</div> },
    { id: 'facts', label: 'Details', w: 170, h: Math.max(11, shown.length * 11), node: <>{shown.map(([v]) => <div key={v} style={{ display: 'flex', fontSize: pt(8), height: pt(11) }}><span style={{ width: pt(42), color: '#6b7280', fontSize: pt(7) }}>{SAMPLE_FACTS[v]?.[0]}</span>{SAMPLE_FACTS[v]?.[1]}</div>)}</> },
    ...(design.qr ? [{ id: 'qr', label: 'QR code', w: 32, h: 32, node: <div style={{ width: '100%', height: '100%', background: 'repeating-conic-gradient(#111 0% 25%, #fff 0% 50%) 50% / 25% 25%' }} /> }] : []),
    ...(kind === 'student' && design.fields.includes('address') ? [{ id: 'address', label: 'Address', w: 150, h: 10, node: <div style={{ fontSize: pt(7), color: '#6b7280' }}>12, Station Road</div> }] : []),
    ...(design.signLabel ? [{ id: 'sign', label: 'Signature line', w: 80, h: 10, node: <div style={{ fontSize: pt(7), color: '#6b7280', textAlign: 'right' }}>{design.signLabel}</div> }] : []),
  ];
  return (
    <div className="col gap-8">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div className="small muted">{upright ? 'The upright layout has fixed places. Choose another layout to move parts.' : (canMove ? 'Preview. Drag a part to place it where you want, or select it and use the arrow keys. Press Save design to keep it.' : 'Preview. Only the school admin can move parts.')}</div>
        {design.layout && <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Reset positions</Button>}
      </div>
      <CardCanvas
        card={ID_CARD} scale={S} parts={parts} spots={spots} defaults={ID_SPOTS} movable={!upright && canMove}
        onMove={(id, spot) => onChange(moved(design.layout, ID_SPOTS, id, spot))}
        backdrop={<>
          {band && <div style={{ position: 'absolute', left: 0, top: 0, right: 0, height: pt(32), background: brand }} />}
          {stripe && <div style={{ position: 'absolute', left: 0, top: pt(8), bottom: pt(8), width: pt(7), background: brand }} />}
          <div style={{ position: 'absolute', inset: 0, borderRadius: pt(8), border: `1px solid ${plainCard ? '#374151' : brand}`, pointerEvents: 'none' }} />
          {plainCard && <div style={{ position: 'absolute', left: pt(8), right: pt(8), top: pt(32), borderTop: '1px solid #374151' }} />}
        </>}
      />
    </div>
  );
}

function AdmitPreview({ design, onChange }: { design: AdmitDesign; onChange: (layout: Spots | null) => void }) {
  const { me } = useAuth();
  const brand = design.color || (me?.settings?.['branding.primary_color'] as string | undefined) || '#2D5BFF';
  const school = me?.school?.name ?? 'Your school';
  const S = 0.9;
  const pt = (n: number) => n * S;
  const parts: Part[] = [
    ...(design.logo ? [{ id: 'logo', label: 'School logo', w: 40, h: 40, node: <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: pt(12), fontWeight: 700, color: brand }}>{initials(school)}</div> }] : []),
    { id: 'title', label: 'School name and heading', w: ADMIT_CARD.w - 88, h: 36, node: <div style={{ textAlign: 'center' }}><div style={{ fontSize: pt(14), fontWeight: 700, color: brand }}>{school}</div><div style={{ fontSize: pt(10) }}>{design.title} · Half Yearly Examination</div></div> },
    { id: 'student', label: 'Student name and class', w: design.photo ? ADMIT_CARD.w - 70 : ADMIT_CARD.w, h: 36, node: <><div style={{ fontSize: pt(12), fontWeight: 700 }}>Aarav Sharma</div><div style={{ fontSize: pt(9.5) }}>Class V - A &nbsp; Roll 12 &nbsp; Adm. no. ADM-0001</div></> },
    ...(design.photo ? [{ id: 'photo', label: 'Photo', w: 56, h: 68, node: <div className="card-photo-box">Photo</div> }] : []),
  ];
  const spots = design.layout ?? ADMIT_SPOTS;
  const can = !!me && me.permissions?.includes('settings.write') !== false;
  const zone = design.photo ? 124 : 92;
  return (
    <div className="col gap-8">
      <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
        <div className="small muted">Preview of the top of the card. Drag a part to place it above the grey area. The subject table and signatures below stay where they are.</div>
        {design.layout && <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Reset positions</Button>}
      </div>
      <CardCanvas
        card={ADMIT_CARD} scale={S} parts={parts} spots={spots} defaults={ADMIT_SPOTS} movable={can} maxY={zone}
        onMove={(id, spot) => onChange(moved(design.layout, ADMIT_SPOTS, id, spot))}
        backdrop={<>
          <div style={{ position: 'absolute', left: 0, right: 0, top: pt(44), borderTop: `1px solid ${brand}` }} />
          <div style={{ position: 'absolute', left: 0, right: 0, top: pt(zone + 2), bottom: 0, background: 'repeating-linear-gradient(#f3f4f6 0 1px, transparent 1px 16px)', opacity: 0.8 }} />
        </>}
      />
    </div>
  );
}

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

function AdmitEditor({ saved }: { saved: AdmitDesign }) {
  const { design, set, buttons } = useDesign('admit', saved);
  // Kept as typed, so a new line or a comma is not swallowed while writing.
  const [notes, setNotes] = useState(saved.instructions.join('\n'));
  const [signs, setSigns] = useState(saved.signLabels.join(', '));
  return (
    <>
      <Card title="Design">
        <div className="col gap-16">
          <AdmitPreview design={design} onChange={(layout) => set({ layout })} />
          <Field label="Heading" htmlFor="admit-title"><Input id="admit-title" maxLength={30} value={design.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Cards on one A4 page">
            <div className="chips">
              {([1, 2] as const).map((n) => <button key={n} type="button" className="chip" aria-pressed={design.perPage === n} onClick={() => set({ perPage: n })}>{n}</button>)}
            </div>
          </Field>
          <Colour value={design.color} onChange={(color) => set({ color })} />
          <div className="row-wrap gap-16">
            <Tick label="Photo" checked={design.photo} onChange={(photo) => set({ photo })} />
            <Tick label="School logo" checked={design.logo} onChange={(logo) => set({ logo })} />
            <Tick label="Column for the invigilator's sign" checked={design.invigilator} onChange={(invigilator) => set({ invigilator })} />
          </div>
          <Field label="Instructions for students" htmlFor="admit-notes" hint="One per line, up to 6 lines.">
            <Textarea id="admit-notes" rows={4} value={notes} onChange={(e) => { setNotes(e.target.value); set({ instructions: lines(e.target.value).slice(0, 6).map((l) => l.slice(0, 110)) }); }} />
          </Field>
          <Field label="Signatures at the bottom" htmlFor="admit-signs" hint="Up to 3, separated by commas.">
            <Input id="admit-signs" value={signs} onChange={(e) => { setSigns(e.target.value); set({ signLabels: e.target.value.split(',').map((s) => s.trim().slice(0, 30)).filter(Boolean).slice(0, 3) }); }} />
          </Field>
          {buttons}
        </div>
      </Card>
      <Alert tone="info">To print admit cards, open the exam in <Link to="/exams">Exams & marks</Link>, set the date sheet, then choose Admit cards. Photos are the ones added on the Student ID tab.</Alert>
    </>
  );
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Add one photo at a time, or many files named by admission number or roll number. */
function PhotoList({ kind, people }: { kind: 'student' | 'staff'; people: Person[] }) {
  const toast = useToast();
  const refresh = useRefresh('cards');
  const [busy, setBusy] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);

  const upload = async (person: Person, file: File) => {
    await api(`/cards/photo/${kind}/${person.id}`, { method: 'PUT', body: { dataUrl: await toPhoto(file) } });
  };
  const one = async (person: Person, file: File | undefined) => {
    if (!file) return;
    setBusy(person.id);
    try { await upload(person, file); toast.ok(`Photo of ${person.name} saved`); } catch (e) { toast.error(e); } finally { setBusy(''); refresh(); }
  };
  const many = async (files: File[]) => {
    const missed: string[] = [];
    let saved = 0;
    setBusy('many');
    for (const file of files) {
      const name = plain(file.name.replace(/\.[^.]*$/, ''));
      const person = people.find((p) => plain(p.sub) === name) ?? people.find((p) => p.rollNo !== null && plain(p.rollNo) === name);
      if (!person) { missed.push(file.name); continue; }
      try { await upload(person, file); saved++; } catch { missed.push(file.name); }
    }
    setSkipped(missed);
    setBusy('');
    refresh();
    if (saved) toast.ok(`${saved} photos saved`);
  };

  return (
    <>
      {kind === 'student' && (
        <div className="col gap-8" style={{ padding: 12 }}>
          <label className="btn" style={{ alignSelf: 'flex-start' }}>
            <Camera /> {busy === 'many' ? 'Saving…' : 'Add many photos'}
            <input type="file" accept="image/*" multiple hidden aria-label="Many photo files" disabled={!!busy}
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void many(files); }} />
          </label>
          <span className="tiny muted">Name each file by roll number (12.jpg) or admission number.</span>
          {skipped.length > 0 && <Alert tone="warn">Not saved: {skipped.join(', ')}</Alert>}
        </div>
      )}
      {people.map((p) => (
        <div key={p.id} className="m-item" style={{ cursor: 'default' }}>
          <Thumb kind={kind} person={p} />
          <div className="grow"><div className="t">{p.name}</div><div className="s">{p.rollNo ? `Roll ${p.rollNo} · ` : ''}{p.sub}</div></div>
          <label className="btn btn-sm">
            <Camera /> {busy === p.id ? 'Saving…' : p.hasPhoto ? 'Change' : 'Add photo'}
            <input type="file" accept="image/*" hidden aria-label={`Photo of ${p.name}`} disabled={!!busy}
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void one(p, file); }} />
          </label>
          {p.hasPhoto && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Remove photo of ${p.name}`}
            onClick={async () => { try { await api(`/cards/photo/${kind}/${p.id}`, { method: 'DELETE' }); } catch (e) { toast.error(e); } refresh(); }} />}
        </div>
      ))}
    </>
  );
}

function Thumb({ kind, person }: { kind: 'student' | 'staff'; person: Person }) {
  const q = useApi<{ photo: string | null }>(['cards', 'photo', kind, person.id], person.hasPhoto ? `/cards/photo/${kind}/${person.id}` : null);
  const box = { width: 36, height: 45, borderRadius: 4, flex: 'none' } as const;
  return person.hasPhoto && q.data?.photo
    ? <img src={q.data.photo} alt={person.name} style={{ ...box, objectFit: 'cover' }} />
    : <span aria-hidden style={{ ...box, border: '1px dashed var(--line, #cbd5e1)' }} />;
}

function StudentPhotos() {
  const toast = useToast();
  const [section, setSection] = useState('');
  const q = useApi<Person[]>(['cards', 'people', 'student', section], section ? '/cards/people/student' : null, { sectionId: section }, { staleTime: 0 });
  const done = q.data?.filter((p) => p.hasPhoto).length ?? 0;
  return (
    <Card title="Photos and printing" pad={false}>
      <div className="row-wrap" style={{ padding: 12 }}>
        <div style={{ minWidth: 180 }}><SectionSelect value={section} onChange={setSection} all="Choose a section…" /></div>
        <Button variant="primary" icon={<Printer />} disabled={!q.data?.length} onClick={() => openPdf(`/students/id-cards.pdf?sectionId=${section}`).catch(toast.error)}>Print ID cards</Button>
        {q.data && <span className="small muted">{done} of {q.data.length} have a photo</span>}
      </div>
      {!section ? null : q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={4} />
        : q.data.length === 0 ? <Empty title="No students in this section" /> : <PhotoList key={section} kind="student" people={q.data} />}
    </Card>
  );
}

function StaffPhotos() {
  const toast = useToast();
  const q = useApi<Person[]>(['cards', 'people', 'staff'], '/cards/people/staff', undefined, { staleTime: 0 });
  return (
    <Card title="Photos and printing" pad={false}>
      <div className="row-wrap" style={{ padding: 12 }}>
        <Button variant="primary" icon={<Printer />} disabled={!q.data?.length} onClick={() => openPdf('/cards/staff.pdf').catch(toast.error)}>Print staff ID cards</Button>
        {q.data && <span className="small muted">{q.data.filter((p) => p.hasPhoto).length} of {q.data.length} have a photo</span>}
      </div>
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={4} /> : <PhotoList kind="staff" people={q.data} />}
    </Card>
  );
}
