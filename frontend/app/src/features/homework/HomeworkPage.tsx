import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Image as ImageIcon, NotebookPen, Paperclip, Pencil, PenSquare, Trash2, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/query';
import { api, openPdf } from '@/lib/api';
import { useIsMobile } from '@/lib/hooks';
import { fmtDate, todayLocal } from '@/lib/format';
import { Alert, Badge, Button, Card, Empty, ErrorState, Field, Input, Modal, Pager, Select, SkeletonList, Textarea, errorMessage, useConfirm, useToast } from '@/ui';
import { Page } from '@/layout/Shell';
import { ChildSwitcher, useChild } from '../parent/common';
import { useClasses } from '../shared';
import { SubjectField, useSubjects } from '../master/SubjectField';

interface HwFile { id: string; name: string; mime: string; size: number }
interface Homework { id: string; sectionId: string; subject: string; title: string; details: string; dueDate: string; editedAt: string | null; createdBy: string | null; author: string | null; sectionLabel: string; files: HwFile[] }

const MAX_FILES = 3;
const MAX_BYTES = 2 * 1024 * 1024;
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** A big photo is made smaller before it is sent, so a phone picture fits the 2 MB limit. PDFs are sent as they are. */
async function prepare(file: File): Promise<{ name: string; dataUrl: string }> {
  const read = (blob: Blob) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(new Error('This file could not be read.')); r.readAsDataURL(blob); });
  if (file.type === 'application/pdf') {
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is larger than 2 MB. Choose a smaller PDF.`);
    return { name: file.name, dataUrl: await read(file) };
  }
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') throw new Error(`${file.name}: choose a PNG or JPEG picture, or a PDF.`);
  if (file.size <= 700 * 1024) return { name: file.name, dataUrl: await read(file) };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
  if (!blob || blob.size > MAX_BYTES) throw new Error(`${file.name} is too large even after making it smaller.`);
  return { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', dataUrl: await read(blob) };
}

type SectionOption = { id: string; label: string };

function List({ items, onRemove, canRemove, onEdit, showSection, fileUrl }: { items: Homework[]; showSection?: boolean; canRemove?: (h: Homework) => boolean; onRemove?: (h: Homework) => void; onEdit?: (h: Homework) => void; fileUrl: (f: HwFile) => string }) {
  const today = todayLocal();
  const toast = useToast();
  return (
    <div>
      {items.map((h) => (
        <div key={h.id} className="m-item" style={{ alignItems: 'flex-start', cursor: 'default' }}>
          <span className="m-icon"><NotebookPen /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="t">{h.title}</div>
            {h.details && <div className="s" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{h.details}</div>}
            <div className="row-wrap mt-4" style={{ gap: 6 }}>
              <Badge>{h.subject}</Badge>
              {showSection && <Badge>{h.sectionLabel}</Badge>}
              <Badge tone={h.dueDate < today ? '' : h.dueDate === today ? 'warn' : 'info'}>{h.dueDate === today ? 'Due today' : `Due ${fmtDate(h.dueDate, 'short')}`}</Badge>
              {h.editedAt && <Badge>Edited</Badge>}
              {h.author && <span className="tiny muted">{h.author}</span>}
            </div>
            {h.files.length > 0 && (
              <div className="row-wrap mt-4" style={{ gap: 6 }}>
                {h.files.map((f) => (
                  <button key={f.id} type="button" className="chip" aria-label={`Open ${f.name}`} onClick={() => openPdf(fileUrl(f)).catch(toast.error)}>
                    {f.mime === 'application/pdf' ? <FileText size={14} /> : <ImageIcon size={14} />} {f.name} <span className="tiny muted">{kb(f.size)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {onEdit && canRemove?.(h) && <Button variant="ghost" size="sm" iconOnly aria-label={`Edit ${h.title}`} icon={<Pencil />} onClick={() => onEdit(h)} />}
          {onRemove && canRemove?.(h) && <Button variant="ghost" size="sm" iconOnly aria-label={`Remove ${h.title}`} icon={<Trash2 />} onClick={() => onRemove(h)} />}
        </div>
      ))}
    </div>
  );
}

const nothing = <Empty icon={<NotebookPen />} title="No homework yet">Homework given by teachers appears here.</Empty>;

export default function HomeworkPage() {
  const { isParent } = useAuth();
  return isParent ? <ParentHomework /> : <StaffHomework />;
}

function ParentHomework() {
  const { kids, child, select } = useChild();
  const q = useApi<Homework[]>(['homework', 'child', child?.id], child ? `/parent/children/${child.id}/homework` : null);
  return (
    <Page title="Homework" sub={child ? `${child.firstName} · ${child.className}-${child.sectionName}` : ' '} back>
      <div className="col gap-12">
        <ChildSwitcher kids={kids} value={child?.id} onChange={select} />
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList /> : q.data.length === 0 ? nothing : <List items={q.data} fileUrl={(f) => `/parent/children/${child!.id}/homework/files/${f.id}`} />}
        </Card>
      </div>
    </Page>
  );
}

function StaffHomework() {
  const { can, me } = useAuth();
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const writer = can('homework.write');
  const [sectionId, setSectionId] = useState('');
  const [page, setPage] = useState(1);
  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<Homework | null>(null);
  const [subject, setSubject] = useState('');
  const [mine, setMine] = useState(false);
  const subjects = useSubjects();
  const sections = useApi<SectionOption[]>(['homework', 'sections'], writer ? '/homework/sections' : null);
  const params = { sectionId, page, pageSize: 20, subject: subject || undefined, mine: mine ? 'true' : undefined };
  const q = useApi<{ items: Homework[]; total: number }>(['homework', params], '/homework', params, { keep: true });

  const remove = async (h: Homework) => {
    if (!(await ask({ title: 'Remove homework?', body: `“${h.title}” will disappear for ${h.sectionLabel}.`, confirm: 'Remove', danger: true }))) return;
    try {
      await api(`/homework/${h.id}`, { method: 'DELETE' });
      toast.ok('Homework removed');
      void qc.invalidateQueries({ queryKey: ['homework'] });
    } catch (e) { toast.error(e); }
  };

  return (
    <Page title="Homework" sub={q.data ? `${q.data.total} given` : ' '}
      actions={writer && !mobile && <Button variant="primary" icon={<PenSquare />} onClick={() => setComposing(true)}>Give homework</Button>}>
      <div className="col gap-12">
        <div className="row-wrap" style={{ gap: 10, alignItems: 'center' }}>
          {(sections.data?.length ?? 0) > 1 && (
            <div style={{ minWidth: mobile ? '100%' : 200 }}>
              <Select aria-label="Section" value={sectionId} onChange={(e) => { setSectionId(e.target.value); setPage(1); }}>
                <option value="">All my sections</option>
                {sections.data!.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
            </div>
          )}
          {subjects.length > 0 && (
            <div style={{ minWidth: mobile ? '100%' : 180 }}>
              <Select aria-label="Subject" value={subject} onChange={(e) => { setSubject(e.target.value); setPage(1); }}>
                <option value="">All subjects</option>
                {[...new Set(subjects.map((x) => x.name))].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </div>
          )}
          {writer && <label className="row gap-8 small"><input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} /> Only mine</label>}
        </div>
        <Card pad={false}>
          {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
            : !q.data ? <SkeletonList />
            : q.data.items.length === 0 ? nothing
            : <List items={q.data.items} showSection fileUrl={(f) => `/homework/files/${f.id}`} onEdit={writer ? setEditing : undefined} onRemove={writer ? remove : undefined} canRemove={(h) => can('timetable.manage') || h.createdBy === me?.user.id} />}
          <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
        </Card>
      </div>
      {writer && mobile && <button className="m-fab" aria-label="Give homework" onClick={() => setComposing(true)}><PenSquare /></button>}
      {(composing || editing) && <HomeworkForm sections={sections.data ?? []} initialSection={sectionId} editing={editing} onClose={() => { setComposing(false); setEditing(null); }} />}
      {dialog}
    </Page>
  );
}

function HomeworkForm({ sections, initialSection, editing, onClose }: { sections: SectionOption[]; initialSection: string; editing: Homework | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ sectionId: editing?.sectionId ?? initialSection, subject: editing?.subject ?? '', title: editing?.title ?? '', details: editing?.details ?? '', dueDate: editing?.dueDate ?? '' });
  const [kept, setKept] = useState<HwFile[]>(editing?.files ?? []);
  const [removed, setRemoved] = useState<string[]>([]);
  const [fresh, setFresh] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sectionId = f.sectionId || sections[0]?.id || '';
  const classId = useClasses().data?.find((c) => c.sections.some((s) => s.id === sectionId))?.id;
  const room = MAX_FILES - kept.length - fresh.length;
  const pick = (list: FileList | null) => {
    if (!list) return;
    const chosen = [...list];
    if (chosen.length > room) setErr(`A homework can have at most ${MAX_FILES} files.`); else setErr(null);
    setFresh((now) => [...now, ...chosen.slice(0, Math.max(0, room))]);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      // Check every file first, so nothing is saved when one cannot be sent.
      const ready = await Promise.all(fresh.map(prepare));
      const saved = editing
        ? await api(`/homework/${editing.id}`, { method: 'PUT', body: { subject: f.subject, title: f.title, details: f.details, dueDate: f.dueDate } })
        : await api('/homework', { body: { ...f, sectionId } });
      const id = saved.id as string;
      let failed = 0;
      for (const gone of removed) await api(`/homework/${id}/files/${gone}`, { method: 'DELETE' }).catch(() => { failed++; });
      for (const file of ready) await api(`/homework/${id}/files`, { body: file }).catch(() => { failed++; });
      void qc.invalidateQueries({ queryKey: ['homework'] });
      toast.ok(`${editing ? 'Homework changed' : 'Homework sent'} — parents are being notified${saved.note ? `. ${saved.note}` : ''}`);
      if (failed) toast.error(`${failed} file${failed > 1 ? 's' : ''} could not be saved. Open the homework with the pencil to try again.`);
      onClose();
    } catch (e2) { setErr(errorMessage(e2)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} wide title={editing ? 'Change homework' : 'Give homework'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="hw-form" loading={busy} disabled={!sectionId}>{editing ? 'Save' : 'Send'}</Button></>}>
      <form id="hw-form" className="col gap-12" onSubmit={submit}>
        {err && <Alert tone="bad">{err}</Alert>}
        {sections.length === 0 && <Alert tone="info">No section is assigned to you. Ask the school admin to add you to the timetable.</Alert>}
        <div className="form-grid">
          <Field label="Class" htmlFor="h-sec"><Select id="h-sec" value={sectionId} disabled={!!editing} onChange={(e) => setF({ ...f, sectionId: e.target.value })}>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
          <Field label="Subject" htmlFor="h-sub"><SubjectField id="h-sub" classId={classId} value={f.subject} onChange={(subject) => setF((now) => ({ ...now, subject }))} placeholder="e.g. Mathematics" /></Field>
        </div>
        <Field label="Title" htmlFor="h-title"><Input id="h-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required minLength={3} maxLength={140} placeholder="e.g. Exercise 7.2, questions 1 to 10" /></Field>
        <Field label="Details (optional)" htmlFor="h-det"><Textarea id="h-det" value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} rows={4} maxLength={4000} /></Field>
        <Field label="Due date" htmlFor="h-due"><Input id="h-due" type="date" value={f.dueDate} min={editing ? undefined : todayLocal()} onChange={(e) => setF({ ...f, dueDate: e.target.value })} required /></Field>
        <Field label="Attachments (optional)" htmlFor="h-file" hint={`Up to ${MAX_FILES} files: pictures (PNG, JPEG) or PDF, 2 MB each. Big photos are made smaller for you.`}>
          <div className="col gap-8">
            {(kept.length > 0 || fresh.length > 0) && (
              <div className="row-wrap" style={{ gap: 6 }}>
                {kept.map((x) => (
                  <span key={x.id} className="chip"><Paperclip size={14} /> {x.name} <span className="tiny muted">{kb(x.size)}</span>
                    <button type="button" className="icon-x" aria-label={`Remove ${x.name}`} onClick={() => { setKept(kept.filter((k) => k.id !== x.id)); setRemoved([...removed, x.id]); }}><X size={14} /></button></span>
                ))}
                {fresh.map((x, i) => (
                  <span key={`${x.name}-${i}`} className="chip"><Paperclip size={14} /> {x.name} <span className="tiny muted">{kb(x.size)}</span>
                    <button type="button" className="icon-x" aria-label={`Remove ${x.name}`} onClick={() => setFresh(fresh.filter((_, j) => j !== i))}><X size={14} /></button></span>
                ))}
              </div>
            )}
            {room > 0 && <input id="h-file" type="file" accept="image/png,image/jpeg,application/pdf" multiple onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />}
          </div>
        </Field>
      </form>
    </Modal>
  );
}
