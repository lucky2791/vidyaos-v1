import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Alert, Button, Field, Input, Modal, Select, Textarea, errorMessage, useToast } from '@/ui';
import { SectionSelect } from '../shared';

type Guardian = { name: string; phone: string; email: string; relation: string };
const BLOOD = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Admit (create) or edit a student. Guardians are only entered on admission; later from the profile. */
export function StudentForm({ open, onClose, student, onSaved }: { open: boolean; onClose: () => void; student?: any; onSaved?: (s: any) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing = !!student;
  const [f, setF] = useState(() => ({
    admissionNo: student?.admissionNo ?? '', firstName: student?.firstName ?? '', lastName: student?.lastName ?? '',
    gender: student?.gender ?? 'M', dob: student?.dob ?? '', sectionId: student?.sectionId ?? '', rollNo: student?.rollNo ? String(student.rollNo) : '',
    bloodGroup: student?.bloodGroup ?? '', address: student?.address ?? '', status: student?.status ?? 'active',
    category: student?.category ?? '', apaarId: student?.apaarId ?? '', pen: student?.pen ?? '', previousSchool: student?.previousSchool ?? '',
  }));
  const [guardians, setGuardians] = useState<Guardian[]>([{ name: '', phone: '', email: '', relation: 'Father' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null); setErrors({});
    const body: any = {
      admissionNo: f.admissionNo, firstName: f.firstName, lastName: f.lastName, gender: f.gender, dob: f.dob || null,
      sectionId: f.sectionId, rollNo: f.rollNo ? Number(f.rollNo) : null, bloodGroup: f.bloodGroup || null, address: f.address || null,
      category: f.category || null, apaarId: f.apaarId || null, pen: f.pen || null, previousSchool: f.previousSchool || null,
    };
    if (editing) body.status = f.status;
    else body.guardians = guardians.filter((g) => g.name || g.phone).map((g) => ({ ...g, email: g.email || undefined }));
    try {
      const saved = await api(editing ? `/students/${student.id}` : '/students', { method: editing ? 'PUT' : 'POST', body });
      toast.ok(editing ? 'Student updated' : `${f.firstName} admitted`);
      await qc.invalidateQueries({ queryKey: ['students'] });
      await qc.invalidateQueries({ queryKey: ['student', saved.id] });
      void qc.invalidateQueries({ queryKey: ['classes'] });
      onSaved?.(saved);
      onClose();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setErr(errorMessage(e));
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} wide title={editing ? `Edit ${student.firstName}` : 'Admit a student'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="student-form" loading={busy}>{editing ? 'Save changes' : 'Admit student'}</Button></>}>
      <form id="student-form" onSubmit={submit} className="col gap-16">
        {err && <Alert tone="bad">{err}</Alert>}
        <div className="form-grid">
          <Field label="First name" error={errors.firstName} htmlFor="sf-first"><Input id="sf-first" value={f.firstName} onChange={set('firstName')} required invalid={!!errors.firstName} /></Field>
          <Field label="Last name" htmlFor="sf-last"><Input id="sf-last" value={f.lastName} onChange={set('lastName')} /></Field>
          <Field label="Admission no." error={errors.admissionNo} htmlFor="sf-adm"><Input id="sf-adm" value={f.admissionNo} onChange={set('admissionNo')} required placeholder="KVP/2026/1234" /></Field>
          <Field label="Class & section" error={errors.sectionId} htmlFor="sf-sec"><SectionSelect id="sf-sec" value={f.sectionId} onChange={(v) => setF((s) => ({ ...s, sectionId: v }))} all="Select…" invalid={!!errors.sectionId} /></Field>
          <Field label="Gender" htmlFor="sf-gender"><Select id="sf-gender" value={f.gender} onChange={set('gender')}><option value="M">Male</option><option value="F">Female</option><option value="O">Other</option></Select></Field>
          <Field label="Date of birth" error={errors.dob} htmlFor="sf-dob"><Input id="sf-dob" type="date" value={f.dob} onChange={set('dob')} /></Field>
          <Field label="Roll no." error={errors.rollNo} htmlFor="sf-roll"><Input id="sf-roll" inputMode="numeric" value={f.rollNo} onChange={set('rollNo')} /></Field>
          <Field label="Blood group" htmlFor="sf-blood"><Select id="sf-blood" value={f.bloodGroup} onChange={set('bloodGroup')}>{BLOOD.map((b) => <option key={b} value={b}>{b || '—'}</option>)}</Select></Field>
          {editing && (
            <Field label="Status" htmlFor="sf-status"><Select id="sf-status" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="inactive">Inactive (left)</option><option value="alumni">Alumni (passed out)</option></Select></Field>
          )}
          <Field label="Category" htmlFor="sf-cat"><Select id="sf-cat" value={f.category} onChange={set('category')}><option value="">—</option><option>General</option><option>OBC</option><option>SC</option><option>ST</option><option>EWS</option></Select></Field>
          <Field label="APAAR ID" htmlFor="sf-apaar"><Input id="sf-apaar" value={f.apaarId} onChange={set('apaarId')} maxLength={20} /></Field>
          <Field label="PEN" htmlFor="sf-pen"><Input id="sf-pen" value={f.pen} onChange={set('pen')} maxLength={20} /></Field>
          <Field label="Previous school" htmlFor="sf-prev"><Input id="sf-prev" value={f.previousSchool} onChange={set('previousSchool')} maxLength={120} /></Field>
          <Field label="Address" className="full" htmlFor="sf-addr"><Textarea id="sf-addr" rows={2} style={{ minHeight: 64 }} value={f.address} onChange={set('address')} /></Field>
        </div>
        {!editing && (
          <div className="col gap-12">
            <div className="row between"><h3>Parents / guardians</h3><span className="small muted">Each gets a parent app login with this mobile number.</span></div>
            {guardians.map((g, i) => (
              <div key={i} className="card" style={{ padding: 12 }}>
                <div className="form-grid">
                  <Field label="Name" htmlFor={`g${i}-name`}><Input id={`g${i}-name`} value={g.name} onChange={(e) => setGuardians((s) => s.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></Field>
                  <Field label="Mobile" htmlFor={`g${i}-phone`}><Input id={`g${i}-phone`} inputMode="tel" value={g.phone} onChange={(e) => setGuardians((s) => s.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))} placeholder="98765 43210" /></Field>
                  <Field label="Relation" htmlFor={`g${i}-rel`}><Select id={`g${i}-rel`} value={g.relation} onChange={(e) => setGuardians((s) => s.map((x, j) => (j === i ? { ...x, relation: e.target.value } : x)))}><option>Father</option><option>Mother</option><option>Guardian</option></Select></Field>
                  <Field label="Email (optional)" htmlFor={`g${i}-email`}>
                    <div className="row"><Input id={`g${i}-email`} type="email" value={g.email} onChange={(e) => setGuardians((s) => s.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
                      {guardians.length > 1 && <Button iconOnly variant="ghost" aria-label="Remove guardian" icon={<Trash2 />} onClick={() => setGuardians((s) => s.filter((_, j) => j !== i))} />}</div>
                  </Field>
                </div>
              </div>
            ))}
            {guardians.length < 3 && <Button size="sm" icon={<Plus />} onClick={() => setGuardians((s) => [...s, { name: '', phone: '', email: '', relation: 'Mother' }])} style={{ alignSelf: 'flex-start' }}>Add another guardian</Button>}
          </div>
        )}
      </form>
    </Modal>
  );
}
